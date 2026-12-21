// Closed pilot. Only the test VM can create a configured market.
// This standalone package shares no types or authority with the published market.
module primary::dual;

use std::type_name;
use sui::clock::Clock;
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

const ERole: u64 = 1;
const EPaused: u64 = 2;
const ETerms: u64 = 3;
const ETime: u64 = 4;
const EApproval: u64 = 5;
const EAsset: u64 = 6;
const EPrice: u64 = 7;
const EBuyer: u64 = 8;
const EReferral: u64 = 9;
const EReplay: u64 = 10;
const EConsents: u64 = 11;
const ERevision: u64 = 12;

public struct Plan has copy, drop, store {
    generation: u64, serial: u64, revision: u64, price: u64,
    fixed: bool, evidence: address, expiry: u64, approved: bool,
}
public struct Member has copy, drop, store {
    root: address, recipient: Option<address>, until: u64,
}
public struct Nomination has copy, drop, store {
    member: Member, generation: u64, serial: u64,
}
public struct Market has key {
    id: UID, developer: address, accepted: vector<u8>, paused: bool,
    generation: u64, serial: u64, consents: u8, resume_until: u64,
    plans: Table<ID, Plan>, admitted: Table<ID, bool>,
    pending: Table<address, Nomination>, members: Table<address, Member>,
}
public struct Listing<T: key + store> has key {
    id: UID, market: ID, item: T, price: u64, fixed: bool, revision: u64, evidence: address,
}
public struct Sale has copy, drop {
    market: ID, listing: ID, original: ID, revision: u64, buyer: address,
    price: u64, recipient: Option<address>, commission: u64, treasury: u64,
    fund: u64, each_developer: u64,
}
public struct Decision has copy, drop {
    market: ID, original: ID, serial: u64, approved: bool, revision: u64, price: u64,
}
public struct Status has copy, drop { market: ID, paused: bool, generation: u64 }

fun init(ctx: &mut TxContext) {
    // No setter. A release must replace the sentinel after wallet verification.
    create(@0x0, ORIGINAL, ctx);
}

fun create(developer: address, accepted: vector<u8>, ctx: &mut TxContext) {
    assert!(developer != ADMIN, ERole);
    transfer::share_object(Market {
        id: object::new(ctx), developer, accepted, paused: true,
        generation: 1, serial: 0, consents: 0, resume_until: 0,
        plans: table::new(ctx), admitted: table::new(ctx),
        pending: table::new(ctx), members: table::new(ctx),
    })
}

#[test_only]
public fun fixture<T>(developer: address, ctx: &mut TxContext) {
    create(developer, type_name::with_original_ids<T>().into_string().into_bytes(), ctx)
}

fun owner(ctx: &TxContext) { assert!(ctx.sender() == ADMIN, ERole) }
fun second(m: &Market, ctx: &TxContext) {
    assert!(m.developer != @0x0 && ctx.sender() == m.developer, ERole)
}
fun window(clock: &Clock, expiry: u64) {
    let now = clock.timestamp_ms();
    assert!(now < expiry && expiry - now <= 86400000, ETime)
}
fun next(m: &mut Market): u64 {
    m.serial = m.serial + 1;
    m.serial
}

public fun confirm_payout(m: &mut Market, ctx: &TxContext) {
    assert!(m.paused, EPaused);
    let a = ctx.sender();
    let bit: u8 = if (a == BUYBACK) 1 else if (a == FUND) 2 else if (a == PETER) 4
        else if (a == DEV2) 8 else abort ERole;
    assert!((m.consents & bit) == 0, EReplay);
    m.consents = m.consents | bit;
}
public fun pause(m: &mut Market, ctx: &TxContext) {
    if (ctx.sender() != ADMIN) { second(m, ctx) };
    m.paused = true;
    m.generation = m.generation + 1;
    m.resume_until = 0;
    event::emit(Status { market: object::id(m), paused: true, generation: m.generation })
}
public fun request_open(m: &mut Market, expiry: u64, clock: &Clock, ctx: &TxContext) {
    owner(ctx);
    assert!(m.paused, EPaused);
    window(clock, expiry);
    m.resume_until = expiry;
}
public fun open(m: &mut Market, generation: u64, expiry: u64, clock: &Clock, ctx: &TxContext) {
    second(m, ctx);
    assert!(m.paused && generation == m.generation && m.resume_until == expiry, ETerms);
    window(clock, expiry);
    assert!(m.consents == 15, EConsents);
    m.paused = false;
    m.resume_until = 0;
    event::emit(Status { market: object::id(m), paused: false, generation })
}

// Only pre-reviewed, consenting pilot accounts. Direct is explicit. Linked
// accounts inherit the root's recipient. The approval deadline limits the
// nomination. Confirmed permanent referrals never age out. Only explicitly
// direct accounts have a short clearance and can transition to referred.
public fun nominate(m: &mut Market, buyer: address, root: address, recipient: Option<address>,
    until: u64, clock: &Clock, ctx: &TxContext): u64 {
    owner(ctx);
    window(clock, until);
    assert!(buyer != @0x0 && root != @0x0, EBuyer);
    if (recipient.is_some()) {
        let to = *recipient.borrow();
        assert!(to != @0x0 && to != buyer && to != root, EReferral);
        if (m.members.contains(to)) { assert!(m.members.borrow(to).root != root, EReferral) };
    };
    if (buyer != root) {
        assert!(m.members.contains(root), EBuyer);
        let r = m.members.borrow(root);
        assert!(recipient.is_some() && r.root == root && r.recipient == recipient, EReferral);
    };
    if (m.members.contains(buyer)) {
        let old = m.members.borrow(buyer);
        assert!(old.recipient.is_none() && (recipient.is_some() || old.until < until), EReferral);
    };
    // Never clear a pending permanent registration by proposing a direct sale.
    if (m.pending.contains(buyer)) {
        let prev = m.pending.borrow(buyer);
        if (prev.member.recipient.is_some()) {
            assert!(prev.member.root == root && prev.member.recipient == recipient, EReferral);
        };
    };
    let serial = next(m);
    if (m.pending.contains(buyer)) { m.pending.remove(buyer); };
    m.pending.add(buyer, Nomination {
        member: Member { root, recipient, until }, generation: m.generation, serial,
    });
    serial
}
public fun confirm_member(m: &mut Market, buyer: address, root: address, recipient: Option<address>,
    until: u64, serial: u64, clock: &Clock, ctx: &TxContext) {
    second(m, ctx);
    assert!(m.pending.contains(buyer), EApproval);
    let n = m.pending.remove(buyer);
    window(clock, until);
    assert!(n.generation == m.generation && n.serial == serial &&
        n.member == Member { root, recipient, until }, ETerms);
    if (m.members.contains(buyer)) { m.members.remove(buyer); };
    m.members.add(buyer, n.member);
}

fun record(m: &Market, original: ID, p: Plan) {
    event::emit(Decision { market: object::id(m), original, serial: p.serial,
        approved: p.approved, revision: p.revision, price: p.price })
}
// Revision zero is admission. Positive revisions identify the exact listing state.
public fun propose(m: &mut Market, original: ID, revision: u64, price: u64, fixed: bool,
    evidence: address, expiry: u64, clock: &Clock, ctx: &TxContext): u64 {
    owner(ctx);
    window(clock, expiry);
    assert!(original.to_address() != @0x0 && original.to_address() != EXCLUDED_221 &&
        evidence != @0x0 && (revision > 0) == m.admitted.contains(original), EAsset);
    assert!(price > 0 && price % 200 == 0 && (!fixed || price == FIXED), EPrice);
    let serial = next(m);
    let p = Plan { generation: m.generation, serial, revision, price, fixed, evidence, expiry, approved: false };
    if (m.plans.contains(original)) { m.plans.remove(original); };
    m.plans.add(original, p);
    record(m, original, p);
    serial
}
public fun approve(m: &mut Market, original: ID, serial: u64, revision: u64, price: u64,
    fixed: bool, evidence: address, expiry: u64, clock: &Clock, ctx: &TxContext) {
    second(m, ctx);
    window(clock, expiry);
    assert!(m.plans.contains(original), EApproval);
    let mut p = m.plans.remove(original);
    assert!(!p.approved, EReplay);
    assert!(p == Plan { generation: m.generation, serial, revision, price, fixed,
        evidence, expiry, approved: false }, ETerms);
    p.approved = true;
    m.plans.add(original, p);
    record(m, original, p)
}
public fun revoke(m: &mut Market, original: ID, serial: u64, ctx: &TxContext) {
    if (ctx.sender() != ADMIN) { second(m, ctx) };
    assert!(m.plans.contains(original) && m.plans.borrow(original).serial == serial, EApproval);
    m.plans.remove(original);
}
fun consume(m: &mut Market, original: ID, serial: u64, revision: u64, clock: &Clock): Plan {
    assert!(m.plans.contains(original), EApproval);
    let p = m.plans.remove(original);
    assert!(p.approved && p.serial == serial && p.generation == m.generation, EApproval);
    assert!(p.revision == revision, ERevision);
    window(clock, p.expiry);
    p
}
public fun deposit<T: key + store>(m: &mut Market, item: T, serial: u64,
    clock: &Clock, ctx: &mut TxContext) {
    owner(ctx);
    let original = object::id(&item);
    assert!(type_name::with_original_ids<T>().into_string().as_bytes() == &m.accepted &&
        !m.admitted.contains(original), EAsset);
    let p = consume(m, original, serial, 0, clock);
    m.admitted.add(original, true);
    transfer::share_object(Listing { id: object::new(ctx), market: object::id(m), item,
        price: p.price, fixed: p.fixed, revision: 1, evidence: p.evidence })
}
public fun reprice<T: key + store>(m: &mut Market, listing: &mut Listing<T>, serial: u64,
    clock: &Clock, ctx: &TxContext) {
    owner(ctx);
    assert!(listing.market == object::id(m), EAsset);
    let p = consume(m, object::id(&listing.item), serial, listing.revision, clock);
    assert!(p.fixed == listing.fixed && p.evidence == listing.evidence, ETerms);
    listing.price = p.price;
    listing.revision = listing.revision + 1;
}
public fun cancel<T: key + store>(m: &mut Market, listing: Listing<T>, ctx: &TxContext) {
    owner(ctx);
    let Listing { id, market, item, price: _, fixed: _, revision: _, evidence: _ } = listing;
    assert!(market == object::id(m), EAsset);
    let original = object::id(&item);
    if (m.plans.contains(original)) { m.plans.remove(original); };
    // Retain the admission tombstone. A cancelled or sold original cannot be reused.
    id.delete();
    transfer::public_transfer(item, ADMIN)
}
fun pay(payment: &mut Coin<SUI>, amount: u64, recipient: address, listing: ID, leg: u8, ctx: &mut TxContext) {
    transfer::public_transfer(payment.split(amount, ctx), recipient);
    event::emit(Payout { listing, recipient, amount, leg });
}

public struct Payout has copy, drop { listing: ID, recipient: address, amount: u64, leg: u8 }

// The buyer can demand the expected terms but cannot supply payout instructions.
public fun buy<T: key + store>(m: &mut Market, listing: Listing<T>, generation: u64,
    revision: u64, payment: Coin<SUI>, expected: Option<address>, clock: &Clock, ctx: &mut TxContext) {
    assert!(!m.paused, EPaused);
    assert!(listing.market == object::id(m), EAsset);
    assert!(m.generation == generation && listing.revision == revision, ERevision);
    let buyer = ctx.sender();
    assert!(m.members.contains(buyer), EBuyer);
    let member = *m.members.borrow(buyer);
    let root = *m.members.borrow(member.root);
    let now = clock.timestamp_ms();
    assert!(root.root == member.root, EBuyer);
    if (member.recipient.is_none()) {
        assert!(member.root == buyer && member.until > now, EBuyer);
        if (m.pending.contains(buyer)) {
            assert!(m.pending.borrow(buyer).member.recipient.is_none(), EReferral);
        };
    };
    let recipient = root.recipient;
    assert!(member.recipient == recipient && expected == recipient, EReferral);
    let sale = object::id(&listing);
    let Listing { id, market: _, item, price, fixed: _, revision: _, evidence: _ } = listing;
    assert!(payment.value() == price, EPrice);
    let mut payment = payment;
    let unit = price / 200;
    let treasury = 160 * unit;
    let fund = 10 * unit;
    let commission = if (recipient.is_some()) 8 * unit else 0;
    let each_developer = if (recipient.is_some()) 11 * unit else 15 * unit;
    if (recipient.is_some()) {
        let to = *recipient.borrow();
        assert!(to != buyer && to != member.root, EReferral);
        if (m.members.contains(to)) { assert!(m.members.borrow(to).root != member.root, EReferral) };
        pay(&mut payment, commission, to, sale, 2, ctx);
    };
    pay(&mut payment, treasury, BUYBACK, sale, 0, ctx);
    pay(&mut payment, fund, FUND, sale, 1, ctx);
    pay(&mut payment, each_developer, PETER, sale, 3, ctx);
    pay(&mut payment, each_developer, DEV2, sale, 4, ctx);
    coin::destroy_zero(payment);
    let original = object::id(&item);
    if (m.plans.contains(original)) { m.plans.remove(original); };
    event::emit(Sale { market: object::id(m), listing: sale, original, buyer, revision,
        price, recipient, commission, treasury, fund, each_developer });
    id.delete();
    transfer::public_transfer(item, buyer)
}
