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
// Prior pool purchase 55zdHr5TQgaoHjMz9Af3vBjbdXCcg1fpk9YMaNeADkaE.
const EXCLUDED_221: address = @0xd004b6085b247f51223ccccfa9a293496f1b0fe86ddfd3258632e7cc4df24ce0;
const FIXED: u64 = 25000000000;

const EWrongType: u64 = 1;
const EPrice: u64 = 2;
const EReferral: u64 = 3;
const EPaused: u64 = 4;
const EAdmitted: u64 = 5;
const EAdmin: u64 = 6;
const EStale: u64 = 7;

public struct AdminCap has key { id: UID }
public struct Approval has store, drop {
    original: address, fixed: bool, evidence: address, valid_until: u64, generation: u64, sequence: u64,
}

public struct InventoryIntent has drop {
    domain: vector<u8>, market: ID, generation: u64, original: address,
    fixed: bool, evidence: address, sequence: u64, issued: u64, valid_until: u64,
}

public struct InventoryDecision has copy, drop {
    market: ID, generation: u64, original: address, fixed: bool, evidence: address,
    sequence: u64, valid_until: u64, revoked: bool,
}

public struct Market has key {
    id: UID,
    accepted: vector<u8>,
    paused: bool,
    // One entry per original. Consumed sales remain recorded permanently.
    admitted: Table<ID, bool>,
    eligible: Table<ID, Approval>,
    sequences: Table<ID, u64>,
    used: Table<address, bool>,
    authority: vector<u8>,
    verifier: vector<u8>,
    generation: u64,
    confirmed: u8,
}
public struct Listing<T: key + store> has key {
    id: UID,
    item: T,
    evidence: address,
    price: u64,
    fixed: bool,
    revision: u64,
}
public struct AuthoritySet has copy, drop {
    market: ID, generation: u64, key: vector<u8>, verifier: vector<u8>,
}
public struct MarketState has copy, drop { market: ID, generation: u64, paused: bool }
public struct Consent has copy, drop { market: ID, generation: u64, wallet: address }
public struct KeyProof has drop {
    domain: vector<u8>, market: ID, generation: u64, key: vector<u8>, verifier: vector<u8>,
}
public struct Order has drop {
    domain: vector<u8>, market: ID, listing: ID, item: ID, buyer: address,
    price: u64, fixed: bool, revision: u64, generation: u64, issued: u64, referrer: Option<address>, expires: u64, nonce: address,
}
public struct InventoryChange has copy, drop {
    listing: ID, item: ID, price: u64, fixed: bool, revision: u64, cancelled: bool,
}
public struct Sale has copy, drop {
    nonce: address, settled_ms: u64, market: ID, generation: u64, revision: u64, listing: ID, item: ID, buyer: address, price: u64, fixed: bool,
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
    let eligible: Table<ID, Approval> = table::new(ctx);
    transfer::share_object(Market {
        id: object::new(ctx), accepted, paused: true,
        admitted: table::new(ctx), eligible, sequences: table::new(ctx), used: table::new(ctx),
        authority: vector[], verifier: vector[], generation: 0, confirmed: 0,
    });
}

#[test_only]
public fun fixture<T>(ctx: &mut TxContext) {
    setup(type_name::with_original_ids<T>().into_string().into_bytes(), ctx);
}

#[test_only]
public fun approve_fixture(market: &mut Market, id: ID, fixed: bool) {
    market.eligible.add(id, Approval {
        original: id.to_address(), fixed, evidence: @0x1, valid_until: 60000, generation: market.generation, sequence: 0,
    });
}

#[test_only]
public fun fixture_keys(market: &mut Market, key: vector<u8>, verifier: vector<u8>) {
    market.authority = key;
    market.verifier = verifier;
    market.confirmed = 15;
    market.generation = 1;
}

fun check_admin(ctx: &TxContext) {
    assert!(ctx.sender() == ADMIN, EAdmin);
}

public fun set_paused(_: &AdminCap, market: &mut Market, paused: bool, ctx: &TxContext) {
    check_admin(ctx);
    if (paused) {
        market.generation = market.generation + 1;
    } else {
        assert!(market.authority.length() == 32 && market.verifier.length() == 32
            && market.confirmed == 15, EAdmin);
    };
    market.paused = paused;
    event::emit(MarketState { market: object::id(market), generation: market.generation, paused });
}

/// Rotation always clears all four consents. Each proof binds both roles.
public fun set_authority(
    _: &AdminCap, market: &mut Market, key: vector<u8>, verifier: vector<u8>,
    signature: vector<u8>, counter_signature: vector<u8>, ctx: &TxContext,
) {
    check_admin(ctx);
    assert!(market.paused && key.length() == 32 && verifier.length() == 32 && key != verifier, EAdmin);
    let generation = market.generation + 1;
    let proof = bcs::to_bytes(&KeyProof {
        domain: b"nftree.net/sui:mainnet/keys/v2", market: object::id(market), generation, key, verifier,
    });
    assert!(ed25519::ed25519_verify(&signature, &key, &proof)
        && ed25519::ed25519_verify(&counter_signature, &verifier, &proof), EAdmin);
    market.authority = key;
    market.verifier = verifier;
    market.generation = generation;
    market.confirmed = 0;
    event::emit(AuthoritySet { market: object::id(market), generation, key, verifier });
}

/// A sponsor cannot substitute the sender. Bind consent to the exact key pair.
public fun confirm_keys(
    market: &mut Market, generation: u64, key: vector<u8>, verifier: vector<u8>, ctx: &TxContext,
) {
    assert!(market.paused && key.length() == 32 && market.generation == generation
        && market.authority == key && market.verifier == verifier, EAdmin);
    let wallet = ctx.sender();
    let bit: u8 = if (wallet == BUYBACK) 1 else if (wallet == FUND) 2
        else if (wallet == PETER) 4 else if (wallet == DEV2) 8 else abort EAdmin;
    assert!((market.confirmed & bit) == 0, EAdmin);
    market.confirmed = market.confirmed | bit;
    event::emit(Consent { market: object::id(market), generation, wallet });
}

public fun next_sequence(market: &Market, original: address): u64 {
    let token = object::id_from_address(original);
    if (market.sequences.contains(token)) *market.sequences.borrow(token) + 1 else 1
}

fun decision(market: &Market, grant: &Approval, revoked: bool) {
    event::emit(InventoryDecision {
        market: object::id(market), generation: grant.generation, original: grant.original,
        fixed: grant.fixed, evidence: grant.evidence, sequence: grant.sequence,
        valid_until: grant.valid_until, revoked,
    });
}

/// Authorizes one admission only. No NFT or collection capability is an input.
public fun approve_inventory(
    _: &AdminCap, market: &mut Market, original: address, fixed: bool, evidence: address,
    sequence: u64, issued: u64, valid_until: u64, signature: vector<u8>,
    counter_signature: vector<u8>, clock: &Clock, ctx: &TxContext,
) {
    check_admin(ctx);
    assert!(!market.paused, EPaused);
    let token = object::id_from_address(original);
    assert!(original != @0x0 && original != EXCLUDED_221 && evidence != @0x0
        && !market.admitted.contains(token) && !market.eligible.contains(token), EAdmitted);
    let now = clock.timestamp_ms();
    assert!(issued <= now && now < valid_until && valid_until - issued <= 86400000
        && sequence == next_sequence(market, original), EStale);
    let generation = market.generation;
    let bytes = bcs::to_bytes(&InventoryIntent {
        domain: b"nftree.net/sui:mainnet/inventory/v1", market: object::id(market),
        generation, original, fixed, evidence, sequence, issued, valid_until,
    });
    assert!(signature.length() == 64 && counter_signature.length() == 64
        && ed25519::ed25519_verify(&signature, &market.authority, &bytes)
        && ed25519::ed25519_verify(&counter_signature, &market.verifier, &bytes), EAdmin);
    if (market.sequences.contains(token)) {
        *market.sequences.borrow_mut(token) = sequence;
    } else {
        market.sequences.add(token, sequence);
    };
    let grant = Approval { original, fixed, evidence, valid_until, generation, sequence };
    decision(market, &grant, false);
    market.eligible.add(token, grant);
}

/// Also available when paused. A delayed revocation cannot remove a newer grant.
public fun revoke_inventory(
    _: &AdminCap, market: &mut Market, original: address, sequence: u64, ctx: &TxContext,
) {
    check_admin(ctx);
    let token = object::id_from_address(original);
    assert!(market.eligible.contains(token), EAdmitted);
    let grant = market.eligible.remove(token);
    assert!(grant.sequence == sequence, EStale);
    decision(market, &grant, true);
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
    _: &AdminCap, market: &mut Market, item: T, price: u64, fixed: bool, clock: &Clock, ctx: &mut TxContext,
) {
    check_admin(ctx);
    assert!(!market.paused, EPaused);
    assert!(type_name::with_original_ids<T>().into_string().as_bytes() == &market.accepted, EWrongType);
    validate_price(price, fixed);
    let token = object::id(&item);
    assert!(!market.admitted.contains(token), EAdmitted);
    assert!(token.to_address() != EXCLUDED_221 && market.eligible.contains(token), EAdmitted);
    let grant = market.eligible.remove(token);
    assert!(grant.fixed == fixed && grant.original == token.to_address(), EAdmitted);
    assert!(market.generation == grant.generation && clock.timestamp_ms() < grant.valid_until, EStale);
    market.admitted.add(token, true);
    let listing = Listing { id: object::new(ctx), item, evidence: grant.evidence, price, fixed, revision: 0 };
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
    // Cancellation cannot resurrect the old inventory approval.
    assert!(market.admitted.remove(object::id(&item)), EAdmitted);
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
    market: &mut Market, listing: Listing<T>, revision: u64, mut payment: Coin<SUI>,
    referrer: Option<address>, issued: u64, expires: u64, nonce: address,
    signature: vector<u8>, counter_signature: vector<u8>, clock: &Clock, ctx: &mut TxContext,
) {
    assert!(!market.paused, EPaused);
    let now = clock.timestamp_ms();
    assert!(issued <= now && now < expires && expires - issued <= 120000, EStale);
    assert!(listing.revision == revision && !market.used.contains(nonce), EStale);
    let order = Order {
        domain: b"nftree.net/sui:mainnet/primary/v2", market: object::id(market),
        listing: object::id(&listing), item: object::id(&listing.item), buyer: ctx.sender(),
        price: listing.price, fixed: listing.fixed, revision, generation: market.generation,
        issued, referrer, expires, nonce,
    };
    let bytes = bcs::to_bytes(&order);
    assert!(signature.length() == 64 && counter_signature.length() == 64, EReferral);
    assert!(ed25519::ed25519_verify(&signature, &market.authority, &bytes)
        && ed25519::ed25519_verify(&counter_signature, &market.verifier, &bytes), EReferral);
    market.used.add(nonce, true);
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
        nonce, settled_ms: now, market: object::id(market), generation: market.generation, revision, listing: sale, item: object::id(&item), buyer, price, fixed,
        referrer, commission, buyback, fund, each_developer,
    });
    id.delete();
    transfer::public_transfer(item, buyer);
}
