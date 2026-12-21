#[test_only]
module primary::dual_tests;

use primary::dual::{Self, Market, Listing};
use sui::clock;
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario::{Self as ts, Scenario};
const BUYBACK: address = @0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f;
const FUND: address = @0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08;
const PETER: address = @0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6;
const DEV2: address = @0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1;
const ADMIN: address = @0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4;
const DEV: address = @0xd;
const BUYER: address = @0xb;
const LINK: address = @0xc;
const REF: address = @0xa;
const PRICE: u64 = 25000000000;
const END: u64 = 60000;

public struct Tree has key, store { id: UID, serial: u64 }
public struct Fake has key, store { id: UID }

fun start(): Scenario {
    let mut s = ts::begin(ADMIN);
    dual::fixture<Tree>(s.ctx());
    s
}

fun consent(s: &mut Scenario, who: address) {
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    dual::confirm_payout(&mut m, s.ctx());
    ts::return_shared(m)
}

fun opening(s: &mut Scenario, all: bool, who: address) {
    consent(s, BUYBACK);
    consent(s, FUND);
    consent(s, PETER);
    if (all) { consent(s, DEV2) };
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::request_open(&mut m, END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    dual::open(&mut m, 1, END, clock::borrow(), s.ctx());
    ts::return_shared(m)
}

fun halt(s: &mut Scenario, who: address) {
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    dual::pause(&mut m, s.ctx());
    ts::return_shared(m)
}

fun enroll(s: &mut Scenario, buyer: address, root: address, recipient: Option<address>) {
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let n = dual::nominate(&mut m, buyer, root, recipient, END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::confirm_member(&mut m, buyer, root, recipient, END, n, clock::borrow(), s.ctx());
    ts::return_shared(m)
}

fun propose(s: &mut Scenario, price: u64, fixed: bool, expiry: u64): (ID, u64) {
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let t = Tree { id: object::new(s.ctx()), serial: 799 };
    let id = object::id(&t);
    transfer::public_transfer(t, ADMIN);
    let n = dual::propose(&mut m, id, 0, price, fixed, @0xe, expiry, clock::borrow(), s.ctx());
    ts::return_shared(m);
    (id, n)
}

fun approve(s: &mut Scenario, who: address, id: ID, n: u64, price: u64, fixed: bool) {
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    dual::approve(&mut m, id, n, 0, price, fixed, @0xe, END, clock::borrow(), s.ctx());
    ts::return_shared(m)
}

fun deposit(s: &mut Scenario, n: u64) {
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let item = s.take_from_sender<Tree>();
    dual::deposit(&mut m, item, n, clock::borrow(), s.ctx());
    ts::return_shared(m)
}

fun list(s: &mut Scenario, price: u64, fixed: bool): ID {
    let (id, n) = propose(s, price, fixed, END);
    approve(s, ADMIN, id, n, price, fixed);
    deposit(s, n);
    id
}

fun checkout(s: &mut Scenario, wallet: address, who: Option<address>, amount: u64, revision: u64, generation: u64) {
    s.next_tx(wallet);
    let mut m = s.take_shared<Market>();
    let l = s.take_shared<Listing<Tree>>();
    let payment = coin::mint_for_testing<SUI>(amount, s.ctx());
    dual::buy(&mut m, l, generation, revision, payment, who, clock::borrow(), s.ctx());
    ts::return_shared(m)
}

fun received(s: &Scenario, wallet: address, amount: u64) {
    let c = s.take_from_address<Coin<SUI>>(wallet);
    assert!(c.value() == amount, 91);
    ts::return_to_address(wallet, c);
}

fun delivered(s: &mut Scenario, wallet: address, id: ID) {
    s.next_tx(wallet);
    let item = s.take_from_sender<Tree>();
    assert!(object::id(&item) == id && item.serial == 799, 92);
    s.return_to_sender(item)
}

fun change(s: &mut Scenario, id: ID) {
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let n = dual::propose(&mut m, id, 1, 42000000000, false, @0xe, END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::approve(&mut m, id, n, 1, 42000000000, false, @0xe, END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let mut l = s.take_shared<Listing<Tree>>();
    dual::reprice(&mut m, &mut l, n, clock::borrow(), s.ctx());
    ts::return_shared(l);
    ts::return_shared(m)
}

#[test]
fun referred() {
    let mut s = start();
    let id = list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    opening(&mut s, true, ADMIN);
    checkout(&mut s, BUYER, option::some(REF), PRICE, 1, 1);
    delivered(&mut s, BUYER, id);
    received(&s, BUYBACK, 20000000000);
    received(&s, FUND, 1250000000);
    received(&s, PETER, 1375000000);
    received(&s, DEV2, 1375000000);
    received(&s, REF, 1000000000);
    s.end();
}

#[test]
fun direct() {
    let mut s = start();
    let id = list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::none());
    opening(&mut s, true, ADMIN);
    checkout(&mut s, BUYER, option::none(), PRICE, 1, 1);
    delivered(&mut s, BUYER, id);
    received(&s, BUYBACK, 20000000000);
    received(&s, FUND, 1250000000);
    received(&s, PETER, 1875000000);
    received(&s, DEV2, 1875000000);
    s.end();
}

#[test]
fun linked_repriced() {
    let mut s = start();
    let id = list(&mut s, PRICE, false);
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    enroll(&mut s, LINK, BUYER, option::some(REF));
    opening(&mut s, true, ADMIN);
    change(&mut s, id);
    checkout(&mut s, LINK, option::some(REF), 42000000000, 2, 1);
    delivered(&mut s, LINK, id);
    received(&s, BUYBACK, 33600000000);
    received(&s, FUND, 2100000000);
    received(&s, PETER, 2310000000);
    received(&s, DEV2, 2310000000);
    received(&s, REF, 1680000000);
    s.end();
}

fun cancellation(who: address, relist: bool) {
    let mut s = start();
    let id = list(&mut s, PRICE, true);
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    dual::cancel(&mut m, s.take_shared<Listing<Tree>>(), s.ctx());
    ts::return_shared(m);
    delivered(&mut s, ADMIN, id);
    if (relist) {
        let mut m = s.take_shared<Market>();
        dual::propose(&mut m, id, 0, PRICE, true, @0xe, END, clock::borrow(), s.ctx());
        ts::return_shared(m);
    };
    s.end();
}
#[test]
fun cancellation_while_paused() { cancellation(ADMIN, false) }
#[test, expected_failure(abort_code = 1, location = dual)]
fun developer_cannot_withdraw() { cancellation(DEV, false) }
#[test, expected_failure(abort_code = 6, location = dual)]
fun cancelled_id_reused() { cancellation(ADMIN, true) }

fun attempt(who: address, recipient: Option<address>, price: u64, revision: u64, generation: u64, stop: address) {
    let mut s = start();
    list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    opening(&mut s, true, ADMIN);
    if (stop != @0x0) { halt(&mut s, stop) };
    checkout(&mut s, who, recipient, price, revision, generation);
    s.end();
}
#[test, expected_failure(abort_code = 8, location = dual)]
fun unknown_buyer() {
    attempt(LINK, option::some(REF), PRICE, 1, 1, @0x0)
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun removed_referral() {
    attempt(BUYER, option::none(), PRICE, 1, 1, @0x0)
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun redirected() {
    attempt(BUYER, option::some(DEV), PRICE, 1, 1, @0x0)
}
#[test, expected_failure(abort_code = 7, location = dual)]
fun short_payment() {
    attempt(BUYER, option::some(REF), PRICE-1, 1, 1, @0x0)
}
#[test, expected_failure(abort_code = 7, location = dual)]
fun overpayment() {
    attempt(BUYER, option::some(REF), PRICE+1, 1, 1, @0x0)
}
#[test, expected_failure(abort_code = 12, location = dual)]
fun old_revision() {
    attempt(BUYER, option::some(REF), PRICE, 0, 1, @0x0)
}
#[test, expected_failure(abort_code = 12, location = dual)]
fun old_generation() {
    attempt(BUYER, option::some(REF), PRICE, 1, 0, @0x0)
}
#[test, expected_failure(abort_code = 2, location = dual)]
fun owner_halt() {
    attempt(BUYER, option::some(REF), PRICE, 1, 1, ADMIN)
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun developer_cannot_halt() {
    attempt(BUYER, option::some(REF), PRICE, 1, 1, DEV)
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun unauthorized_halt() {
    attempt(BUYER, option::some(REF), PRICE, 1, 1, BUYER)
}
#[test, expected_failure(abort_code = 11, location = dual)]
fun missing_payout() {
    let mut s = start();
    opening(&mut s, false, ADMIN);
    s.end();
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun payout_cannot_open() {
    let mut s = start();
    opening(&mut s, true, DEV2);
    s.end();
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun foreign_payout() {
    let mut s = start();
    consent(&mut s, BUYER);
    s.end();
}
#[test, expected_failure(abort_code = 10, location = dual)]
fun repeat_payout() {
    let mut s = start();
    consent(&mut s, FUND);
    consent(&mut s, FUND);
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun self_referral() {
    let mut s = start();
    enroll(&mut s, BUYER, BUYER, option::some(BUYER));
    s.end();
}
#[test, expected_failure(abort_code = 8, location = dual)]
fun missing_root() {
    let mut s = start();
    enroll(&mut s, LINK, BUYER, option::none());
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun linked_referral_bypass() {
    let mut s = start();
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    enroll(&mut s, LINK, BUYER, option::none());
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun replace_referral() {
    let mut s = start();
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    enroll(&mut s, BUYER, BUYER, option::some(DEV));
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun direct_adds_referral() {
    let mut s = start();
    enroll(&mut s, BUYER, BUYER, option::none());
    list(&mut s, PRICE, true);
    opening(&mut s, true, ADMIN);
    checkout(&mut s, BUYER, option::some(REF), PRICE, 1, 1);
    s.end();
}
#[test, expected_failure(abort_code = 7, location = dual)]
fun bad_fixed() {
    let mut s = start();
    propose(&mut s, PRICE + 200, true, END);
    s.end();
}
#[test, expected_failure(abort_code = 7, location = dual)]
fun bad_split() {
    let mut s = start();
    propose(&mut s, PRICE - 1, false, END);
    s.end();
}
// next_tx advances the scenario clock. Compute each offset in the transaction
// that checks it so the two inclusive/exclusive boundaries remain exact.
fun proposal_window(duration: u64) {
    let mut s = start();
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let t = Tree { id: object::new(s.ctx()), serial: 799 };
    let expiry = clock::borrow().timestamp_ms() + duration;
    dual::propose(&mut m, object::id(&t), 0, PRICE, true, @0xe, expiry, clock::borrow(), s.ctx());
    transfer::public_transfer(t, ADMIN);
    ts::return_shared(m);
    s.end();
}

#[test, expected_failure(abort_code = 4, location = dual)]
fun expired() { proposal_window(0) }
#[test]
fun minimum_window() { proposal_window(1) }
#[test]
fun maximum_window() { proposal_window(86400000) }
#[test, expected_failure(abort_code = 4, location = dual)]
fun too_long() { proposal_window(86400001) }
#[test, expected_failure(abort_code = 5, location = dual)]
fun unapproved() {
    let mut s = start();
    let (_, n) = propose(&mut s, PRICE, true, END);
    deposit(&mut s, n);
    s.end();
}
#[test, expected_failure(abort_code = 6, location = dual)]
fun wrong_type() {
    let mut s = start();
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let fake = Fake { id: object::new(s.ctx()) };
    dual::deposit(&mut m, fake, 1, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.end();
}
#[test, expected_failure(abort_code = 2, location = dual)]
fun paused_by_default() {
    let mut s = start();
    list(&mut s, PRICE, true);
    checkout(&mut s, BUYER, option::none(), PRICE, 1, 1);
    s.end();
}
#[test, expected_failure(abort_code = 12, location = dual)]
fun stale_reprice() {
    let mut s = start();
    let id = list(&mut s, PRICE, false);
    change(&mut s, id);
    opening(&mut s, true, ADMIN);
    checkout(&mut s, BUYER, option::none(), PRICE, 1, 1);
    s.end();
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun payout_cannot_approve() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, DEV2, id, n, PRICE, true);
    s.end();
}
#[test, expected_failure(abort_code = 3, location = dual)]
fun changed_price() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n, PRICE + 200, true);
    s.end();
}
#[test, expected_failure(abort_code = 3, location = dual)]
fun changed_mode() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n, PRICE, false);
    s.end();
}
#[test, expected_failure(abort_code = 3, location = dual)]
fun changed_serial() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n + 1, PRICE, true);
    s.end();
}
#[test, expected_failure(abort_code = 10, location = dual)]
fun approval_replay() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n, PRICE, true);
    approve(&mut s, ADMIN, id, n, PRICE, true);
    s.end();
}
#[test, expected_failure(abort_code = 5, location = dual)]
fun halt_invalidates_approval() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n, PRICE, true);
    halt(&mut s, ADMIN);
    deposit(&mut s, n);
    s.end();
}
#[test, expected_failure(abort_code = 5, location = dual)]
fun revoked() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    approve(&mut s, ADMIN, id, n, PRICE, true);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::revoke(&mut m, id, n, s.ctx());
    ts::return_shared(m);
    deposit(&mut s, n);
    s.end();
}
#[test, expected_failure(abort_code = 1, location = dual)]
fun payout_cannot_revoke() {
    let mut s = start();
    let (id, n) = propose(&mut s, PRICE, true, END);
    s.next_tx(DEV2);
    let mut m = s.take_shared<Market>();
    dual::revoke(&mut m, id, n, s.ctx());
    ts::return_shared(m);
    s.end();
}

// Advance well beyond the maximum operator approval window.
fun later(s: &mut Scenario) {
    // Preserve the current epoch and reference gas price. Only advance time.
    let before = clock::borrow().timestamp_ms();
    let elapsed = 35 * 86400000;
    let context = ts::increment_clock_timestamp(ts::ctx_builder(s), elapsed);
    ts::next_with_context(s, context);
    assert!(clock::borrow().timestamp_ms() == before + elapsed, 3500);
}

fun durable(linked: bool) {
    let mut s = start();
    let original = list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    if (linked) { enroll(&mut s, LINK, BUYER, option::some(REF)) };
    opening(&mut s, true, ADMIN);
    later(&mut s);
    let buyer = if (linked) LINK else BUYER;
    checkout(&mut s, buyer, option::some(REF), PRICE, 1, 1);
    delivered(&mut s, buyer, original);
    received(&s, REF, 1000000000);
    s.end();
}
#[test]
fun permanent_after_35_days() { durable(false) }
#[test]
fun linked_after_35_days() { durable(true) }

#[test, expected_failure(abort_code = 8, location = dual)]
fun expired_direct_cannot_bypass() {
    let mut s = start();
    list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::none());
    opening(&mut s, true, ADMIN);
    later(&mut s);
    checkout(&mut s, BUYER, option::none(), PRICE, 1, 1);
    s.end();
}
#[test]
fun existing_direct_buyer_can_follow_referral() {
    let mut s = start();
    list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::none());
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    opening(&mut s, true, ADMIN);
    checkout(&mut s, BUYER, option::some(REF), PRICE, 1, 1);
    s.next_tx(BUYER);
    received(&s, REF, 1000000000);
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun permanent_to_direct_blocked() {
    let mut s = start();
    enroll(&mut s, BUYER, BUYER, option::some(REF));
    enroll(&mut s, BUYER, BUYER, option::none());
    s.end();
}
#[test, expected_failure(abort_code = 9, location = dual)]
fun pending_transition_blocks_direct_purchase() {
    let mut s = start();
    list(&mut s, PRICE, true);
    enroll(&mut s, BUYER, BUYER, option::none());
    opening(&mut s, true, ADMIN);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::nominate(&mut m, BUYER, BUYER, option::some(REF), END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    checkout(&mut s, BUYER, option::none(), PRICE, 1, 1);
    s.end();
}
#[test, expected_failure(abort_code = 4, location = dual)]
fun late_confirmation_blocked() {
    let mut s = start();
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let n = dual::nominate(&mut m, BUYER, BUYER, option::some(REF), END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    later(&mut s);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    dual::confirm_member(&mut m, BUYER, BUYER, option::some(REF), END, n, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = dual)]
fun payout_cannot_confirm_referral() {
    let mut s = start();
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let n = dual::nominate(&mut m, BUYER, BUYER, option::some(REF), END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.next_tx(PETER);
    let mut m = s.take_shared<Market>();
    dual::confirm_member(&mut m, BUYER, BUYER, option::some(REF), END, n, clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.end();
}

#[test]
fun single_admin_batched_calls() {
    let mut s = start();
    consent(&mut s, BUYBACK);
    consent(&mut s, FUND);
    consent(&mut s, PETER);
    consent(&mut s, DEV2);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let item = Tree { id: object::new(s.ctx()), serial: 799 };
    let id = object::id(&item);
    let n = dual::propose(&mut m, id, 0, PRICE, true, @0xe, END, clock::borrow(), s.ctx());
    dual::approve(&mut m, id, n, 0, PRICE, true, @0xe, END, clock::borrow(), s.ctx());
    dual::deposit(&mut m, item, n, clock::borrow(), s.ctx());
    let serial = dual::nominate(&mut m, BUYER, BUYER, option::some(REF), END, clock::borrow(), s.ctx());
    dual::confirm_member(&mut m, BUYER, BUYER, option::some(REF), END, serial, clock::borrow(), s.ctx());
    dual::request_open(&mut m, END, clock::borrow(), s.ctx());
    dual::open(&mut m, 1, END, clock::borrow(), s.ctx());
    ts::return_shared(m);
    checkout(&mut s, BUYER, option::some(REF), PRICE, 1, 1);
    delivered(&mut s, BUYER, id);
    received(&s, REF, 1000000000);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = dual)]
fun reject_pause_peter() {
    let mut s = start();
    consent(&mut s, PETER);
    halt(&mut s, PETER);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = dual)]
fun reject_pause_dev2() {
    let mut s = start();
    consent(&mut s, DEV2);
    halt(&mut s, DEV2);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = dual)]
fun reject_pause_buyback() {
    let mut s = start();
    consent(&mut s, BUYBACK);
    halt(&mut s, BUYBACK);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = dual)]
fun reject_pause_fund() {
    let mut s = start();
    consent(&mut s, FUND);
    halt(&mut s, FUND);
    s.end();
}
