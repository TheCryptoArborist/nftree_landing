#[test_only]
module primary::primary_tests;

use primary::primary::{Self, Market, AdminCap, Listing};
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario::{Self as ts, Scenario};

const ADMIN: address = @0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4;
const BUYER: address = @0xb;
const REF: address = @0xa;
const PRICE: u64 = 25000000000;

public struct Tree has key, store { id: UID, serial: u64 }
public struct Fake has key, store { id: UID }

fun start(): Scenario {
    let mut s = ts::begin(ADMIN);
    primary::fixture<Tree>(s.ctx());
    s.next_tx(ADMIN);
    s
}

fun offer(s: &mut Scenario, price: u64, fixed: bool): ID {
    let mut market = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    primary::set_paused(&cap, &mut market, false, s.ctx());
    let item = Tree { id: object::new(s.ctx()), serial: 42 };
    let id = object::id(&item);
    primary::list(&cap, &mut market, item, price, fixed, s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    id
}

fun checkout(s: &mut Scenario, amount: u64, who: Option<address>) {
    s.next_tx(BUYER);
    let market = s.take_shared<Market>();
    let listing = s.take_shared<Listing<Tree>>();
    let payment = coin::mint_for_testing<SUI>(amount, s.ctx());
    primary::fixture_settle(&market, listing, 0, payment, who, s.ctx());
    ts::return_shared(market);
}

fun received(s: &Scenario, owner: address, expected: u64) {
    let payment = s.take_from_address<Coin<SUI>>(owner);
    assert!(payment.value() == expected, 90);
    ts::return_to_address(owner, payment);
}

fun sale(price: u64, fixed: bool, who: Option<address>, buyback: u64, fund: u64, dev: u64, referral: u64) {
    let mut s = start();
    let id = offer(&mut s, price, fixed);
    checkout(&mut s, price, who);
    s.next_tx(BUYER);
    let item = s.take_from_sender<Tree>();
    assert!(object::id(&item) == id && item.serial == 42, 91);
    s.return_to_sender(item);
    received(&s, @0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f, buyback);
    received(&s, @0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08, fund);
    received(&s, @0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6, dev);
    received(&s, @0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1, dev);
    if (referral > 0) received(&s, REF, referral);
    s.end();
}

#[test]
fun referred() { sale(PRICE, true, option::some(REF), 20000000000, 1250000000, 1375000000, 1000000000) }
#[test]
fun ordinary() { sale(PRICE, true, option::none(), 20000000000, 1250000000, 1875000000, 0) }
#[test]
fun custom_price() { sale(42000000000, false, option::some(REF), 33600000000, 2100000000, 2310000000, 1680000000) }
#[test]
fun smallest() { sale(200, false, option::none(), 160, 10, 15, 0) }

fun attempt(price: u64, amount: u64, who: Option<address>) {
    let mut s = start();
    offer(&mut s, price, true);
    checkout(&mut s, amount, who);
    s.end();
}

#[test, expected_failure(abort_code = 2, location = primary)]
fun fixed_price() { attempt(200, 200, option::none()) }
#[test, expected_failure(abort_code = 2, location = primary)]
fun underpay() { attempt(PRICE, PRICE - 1, option::none()) }
#[test, expected_failure(abort_code = 2, location = primary)]
fun overpay() { attempt(PRICE, PRICE + 1, option::none()) }
#[test, expected_failure(abort_code = 3, location = primary)]
fun self_referral() {
    let mut s = start();
    offer(&mut s, PRICE, true);
    checkout(&mut s, PRICE, option::some(BUYER));
    s.end();
}

#[test, expected_failure(abort_code = 1, location = primary)]
fun wrong_collection() {
    let mut s = start();
    let mut market = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    primary::set_paused(&cap, &mut market, false, s.ctx());
    let fake = Fake { id: object::new(s.ctx()) };
    primary::list(&cap, &mut market, fake, PRICE, false, s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    s.end();
}

#[test, expected_failure(abort_code = 7, location = primary)]
fun stale() {
    let mut s = start();
    offer(&mut s, PRICE, false);
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<AdminCap>();
    let mut listing = s.take_shared<Listing<Tree>>();
    primary::reprice(&cap, &mut listing, 400, s.ctx());
    ts::return_shared(listing);
    s.return_to_sender(cap);
    checkout(&mut s, 400, option::none());
    s.end();
}

#[test]
fun cancel_during_pause() {
    let mut s = start();
    let id = offer(&mut s, PRICE, false);
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<AdminCap>();
    let mut market = s.take_shared<Market>();
    primary::set_paused(&cap, &mut market, true, s.ctx());
    primary::cancel(&cap, &mut market, s.take_shared<Listing<Tree>>(), s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    s.next_tx(ADMIN);
    let item = s.take_from_sender<Tree>();
    assert!(object::id(&item) == id, 92);
    s.return_to_sender(item);
    s.end();
}

#[test, expected_failure(abort_code = 2, location = primary)]
fun fractional_mist() {
    let mut s = start();
    offer(&mut s, 201, false);
    s.end();
}

#[test, expected_failure(abort_code = 4, location = primary)]
fun paused_checkout() {
    let mut s = start();
    offer(&mut s, PRICE, true);
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<AdminCap>();
    let mut market = s.take_shared<Market>();
    primary::set_paused(&cap, &mut market, true, s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    checkout(&mut s, PRICE, option::none());
    s.end();
}

#[test, expected_failure(abort_code = 5, location = primary)]
fun sold_item_cannot_return_to_primary() {
    let mut s = start();
    offer(&mut s, PRICE, true);
    checkout(&mut s, PRICE, option::none());
    s.next_tx(BUYER);
    transfer::public_transfer(s.take_from_sender<Tree>(), ADMIN);
    s.next_tx(ADMIN);
    let mut market = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    primary::list(&cap, &mut market, s.take_from_sender<Tree>(), PRICE, false, s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    s.end();
}

#[test]
fun largest_exact_price() {
    let unit = 92233720368547758;
    sale(unit * 200, false, option::some(REF), unit * 160, unit * 10, unit * 11, unit * 8);
}
