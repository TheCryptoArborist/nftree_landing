/// Local development only. Never receives the original collection's capabilities.
module primary::primary;

use std::type_name;
use std::bcs;
use sui::clock::Clock;
use sui::ed25519;
use sui::coin::{Self, Coin};
use sui::event;
use sui::sui::SUI;
use sui::table::{Self, Table};

const BUYBACK: address = @0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f;
const FUND: address = @0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08;
const PETER: address = @0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6;
const DEV2: address = @0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1;
const ADMIN: address = @0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4;
const ORIGINAL: vector<u8> = b"f6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT";
const FIXED: u64 = 25000000000;

const EWrongType: u64 = 1;
const EPrice: u64 = 2;
const EReferral: u64 = 3;
const EPaused: u64 = 4;
const EAdmitted: u64 = 5;
const EAdmin: u64 = 6;
const EStale: u64 = 7;

public struct AdminCap has key { id: UID }
public struct Market has key {
    id: UID,
    accepted: vector<u8>,
    paused: bool,
    // One entry per original. Consumed sales remain recorded permanently.
    admitted: Table<ID, bool>,
    authority: vector<u8>,
}
public struct Listing<T: key + store> has key {
    id: UID,
    item: T,
    price: u64,
    fixed: bool,
    revision: u64,
}
public struct AuthoritySet has copy, drop { market: ID, key: vector<u8> }
public struct Order has drop {
    domain: vector<u8>, market: ID, listing: ID, item: ID, buyer: address,
    price: u64, revision: u64, referrer: Option<address>, expires: u64, nonce: address,
}
public struct InventoryChange has copy, drop {
    listing: ID, item: ID, price: u64, fixed: bool, revision: u64, cancelled: bool,
}
public struct Sale has copy, drop {
    nonce: address, settled_ms: u64, listing: ID, item: ID, buyer: address, price: u64, fixed: bool,
    referrer: Option<address>, commission: u64, buyback: u64, fund: u64, each_developer: u64,
}
public struct Payout has copy, drop {
    listing: ID, recipient: address, amount: u64, leg: u8,
}

fun init(ctx: &mut TxContext) {
    setup(ORIGINAL, ctx);
}

fun setup(accepted: vector<u8>, ctx: &mut TxContext) {
    transfer::transfer(AdminCap { id: object::new(ctx) }, ADMIN);
    transfer::share_object(Market {
        id: object::new(ctx), accepted, paused: true,
        admitted: table::new(ctx), authority: vector[],
    });
}

#[test_only]
public fun fixture<T>(ctx: &mut TxContext) {
    setup(type_name::with_original_ids<T>().into_string().into_bytes(), ctx);
}

fun check_admin(ctx: &TxContext) {
    assert!(ctx.sender() == ADMIN, EAdmin);
}

public fun set_paused(_: &AdminCap, market: &mut Market, paused: bool, ctx: &TxContext) {
    check_admin(ctx);
    market.paused = paused;
}

/// One-time order verification key. A compromised signer requires a pause.
public fun set_authority(_: &AdminCap, market: &mut Market, key: vector<u8>, ctx: &TxContext) {
    check_admin(ctx);
    assert!(market.paused && market.authority.is_empty() && key.length() == 32, EAdmin);
    market.authority = key;
    event::emit(AuthoritySet { market: object::id(market), key });
}

fun validate_price(price: u64, fixed: bool) {
    // 200 MIST is the smallest increment supporting every exact split.
    assert!(price > 0 && price % 200 == 0 && (!fixed || price == FIXED), EPrice);
}

fun record<T: key + store>(listing: &Listing<T>, cancelled: bool) {
    event::emit(InventoryChange {
        listing: object::id(listing), item: object::id(&listing.item),
        price: listing.price, fixed: listing.fixed, revision: listing.revision, cancelled,
    });
}

public fun list<T: key + store>(
    _: &AdminCap, market: &mut Market, item: T, price: u64, fixed: bool, ctx: &mut TxContext,
) {
    check_admin(ctx);
    assert!(!market.paused, EPaused);
    assert!(type_name::with_original_ids<T>().into_string().as_bytes() == &market.accepted, EWrongType);
    validate_price(price, fixed);
    let token = object::id(&item);
    assert!(!market.admitted.contains(token), EAdmitted);
    market.admitted.add(token, true);
    let listing = Listing { id: object::new(ctx), item, price, fixed, revision: 0 };
    record(&listing, false);
    transfer::share_object(listing);
}

public fun reprice<T: key + store>(
    _: &AdminCap, listing: &mut Listing<T>, price: u64, ctx: &TxContext,
) {
    check_admin(ctx);
    validate_price(price, listing.fixed);
    listing.price = price;
    listing.revision = listing.revision + 1;
    record(listing, false);
}

public fun cancel<T: key + store>(
    _: &AdminCap, market: &mut Market, listing: Listing<T>, ctx: &TxContext,
) {
    check_admin(ctx);
    record(&listing, true);
    let Listing { id, item, .. } = listing;
    market.admitted.remove(object::id(&item));
    id.delete();
    transfer::public_transfer(item, ADMIN);
}

fun pay(payment: &mut Coin<SUI>, amount: u64, recipient: address, listing: ID, leg: u8, ctx: &mut TxContext) {
    transfer::public_transfer(payment.split(amount, ctx), recipient);
    event::emit(Payout { listing, recipient, amount, leg });
}

/// Every purchase requires a short-lived order, including ordinary sales.
/// Consuming the unique shared listing prevents a second execution.
public fun buy<T: key + store>(
    market: &Market, listing: Listing<T>, revision: u64, payment: Coin<SUI>,
    referrer: Option<address>, expires: u64, nonce: address,
    signature: vector<u8>, clock: &Clock, ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    assert!(expires > now && expires - now <= 120000, EStale);
    let order = Order {
        domain: b"nftree.net/sui:mainnet/primary/v1", market: object::id(market),
        listing: object::id(&listing), item: object::id(&listing.item), buyer: ctx.sender(),
        price: listing.price, revision, referrer, expires, nonce,
    };
    assert!(market.authority.length() == 32 && signature.length() == 64, EReferral);
    assert!(ed25519::ed25519_verify(&signature, &market.authority, &bcs::to_bytes(&order)), EReferral);
    settle(market, listing, revision, payment, referrer, nonce, now, ctx);
}

#[test_only]
public fun fixture_settle<T: key + store>(
    market: &Market, listing: Listing<T>, revision: u64, payment: Coin<SUI>,
    referrer: Option<address>, ctx: &mut TxContext,
) {
    settle(market, listing, revision, payment, referrer, @0x0, 0, ctx);
}

fun settle<T: key + store>(
    market: &Market, listing: Listing<T>, revision: u64, mut payment: Coin<SUI>,
    referrer: Option<address>, nonce: address, settled_ms: u64, ctx: &mut TxContext,
) {
    assert!(!market.paused, EPaused);
    assert!(listing.revision == revision, EStale);
    let buyer = ctx.sender();
    let sale = object::id(&listing);
    let Listing { id, item, price, fixed, .. } = listing;
    assert!(payment.value() == price, EPrice);
    let unit = price / 200;
    let buyback = unit * 160;
    let fund = unit * 10;
    let referred = referrer.is_some();
    let commission = if (referred) unit * 8 else 0;
    let each_developer = if (referred) unit * 11 else unit * 15;
    if (referred) {
        let recipient = *referrer.borrow();
        assert!(recipient != buyer, EReferral);
        pay(&mut payment, commission, recipient, sale, 2, ctx);
    };
    pay(&mut payment, buyback, BUYBACK, sale, 0, ctx);
    pay(&mut payment, fund, FUND, sale, 1, ctx);
    pay(&mut payment, each_developer, PETER, sale, 3, ctx);
    pay(&mut payment, each_developer, DEV2, sale, 4, ctx);
    coin::destroy_zero(payment);
    event::emit(Sale {
        nonce, settled_ms, listing: sale, item: object::id(&item), buyer, price, fixed,
        referrer, commission, buyback, fund, each_developer,
    });
    id.delete();
    transfer::public_transfer(item, buyer);
}
