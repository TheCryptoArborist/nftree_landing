#[test_only]
module primary::primary_tests;

use primary::primary::{Self, Market, AdminCap, Listing};
use primary::vectors;
use sui::clock;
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
    let (key, verifier) = vectors::keys();
    primary::fixture_keys(&mut market, key, verifier);
    primary::set_paused(&cap, &mut market, false, s.ctx());
    let item = Tree { id: object::new(s.ctx()), serial: 42 };
    let id = object::id(&item);
    primary::approve_fixture(&mut market, id, fixed);
    primary::list(&cap, &mut market, item, price, fixed, clock::borrow(), s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    id
}

fun checkout(s: &mut Scenario, amount: u64, who: Option<address>) {
    let price = if (amount == PRICE-1 || amount == PRICE+1 || amount == 400) PRICE else amount;
    let (a,b) = vectors::signatures(price, who.is_some());
    submit(s, amount, who, BUYER, 0, 60000, a, b);
}

fun submit(s: &mut Scenario, amount: u64, who: Option<address>, buyer: address,
    issued: u64, expires: u64, a: vector<u8>, b: vector<u8>) {
    s.next_tx(buyer);
    let mut market = s.take_shared<Market>();
    let listing = s.take_shared<Listing<Tree>>();
    let payment = coin::mint_for_testing<SUI>(amount, s.ctx());
    primary::buy(&mut market, listing, 0, payment, who, issued, expires, @0xf,
        a, b, clock::borrow(), s.ctx());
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
fun substituted_self_referral() {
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
    let (key, verifier) = vectors::keys();
    primary::fixture_keys(&mut market, key, verifier);
    primary::set_paused(&cap, &mut market, false, s.ctx());
    let fake = Fake { id: object::new(s.ctx()) };
    primary::list(&cap, &mut market, fake, PRICE, false, clock::borrow(), s.ctx());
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
    primary::list(&cap, &mut market, s.take_from_sender<Tree>(), PRICE, false, clock::borrow(), s.ctx());
    ts::return_shared(market);
    s.return_to_sender(cap);
    s.end();
}

#[test]
fun largest_exact_price() {
    let unit = 92233720368547758;
    sale(unit * 200, false, option::some(REF), unit * 160, unit * 10, unit * 11, unit * 8);
}

#[test, expected_failure(abort_code = 5, location = primary)]
fun unapproved_original() {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (a,b) = vectors::keys();
    primary::fixture_keys(&mut m,a,b);
    primary::set_paused(&cap,&mut m,false,s.ctx());
    let item = Tree { id: object::new(s.ctx()), serial: 42 };
    primary::list(&cap,&mut m,item,PRICE,true,clock::borrow(), s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    s.end();
}

#[test, expected_failure(abort_code = 6, location = primary)]
fun missing_consents() {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (a,b) = vectors::keys();
    let (x,y) = vectors::proofs();
    primary::set_authority(&cap,&mut m,a,b,x,y,s.ctx());
    primary::set_paused(&cap,&mut m,false,s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    s.end();
}

fun altered(buyer: address, target: Option<address>, issued: u64, expires: u64, duplicate: bool) {
    let mut s = start();
    offer(&mut s, PRICE, true);
    let (a,b) = vectors::signatures(PRICE,true);
    submit(&mut s, PRICE, target, buyer, issued, expires, a, if (duplicate) a else b);
    s.end();
}

#[test, expected_failure(abort_code = 3, location = primary)]
fun wrong_buyer() { altered(@0xd,option::some(REF),0,60000,false) }
#[test, expected_failure(abort_code = 3, location = primary)]
fun removed_referral() { altered(BUYER,option::none(),0,60000,false) }
#[test, expected_failure(abort_code = 3, location = primary)]
fun changed_referral() { altered(BUYER,option::some(@0xd),0,60000,false) }
#[test, expected_failure(abort_code = 3, location = primary)]
fun duplicate_signer() { altered(BUYER,option::some(REF),0,60000,true) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun future_order() { altered(BUYER,option::some(REF),50000,60000,false) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun expired_order() { altered(BUYER,option::some(REF),0,1,false) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun excessive_lifetime() { altered(BUYER,option::some(REF),0,120001,false) }

#[test, expected_failure(abort_code = 3, location = primary)]
fun pause_invalidates_old_signatures() {
    let mut s = start();
    offer(&mut s,PRICE,true);
    s.next_tx(ADMIN);
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    primary::set_paused(&cap,&mut m,true,s.ctx());
    primary::set_paused(&cap,&mut m,false,s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    checkout(&mut s,PRICE,option::none());
    s.end();
}

fun confirm(s: &mut Scenario, who: address) {
    s.next_tx(who);
    let mut m = s.take_shared<Market>();
    let (key,verifier) = vectors::keys();
    primary::confirm_keys(&mut m,1,key,verifier,s.ctx());
    ts::return_shared(m);
}

#[test]
fun activate_after_proofs_and_consents() {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (key,verifier) = vectors::keys();
    let (a,b) = vectors::proofs();
    primary::set_authority(&cap,&mut m,key,verifier,a,b,s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    confirm(&mut s,@0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f);
    confirm(&mut s,@0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08);
    confirm(&mut s,@0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6);
    confirm(&mut s,@0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1);
    s.next_tx(ADMIN);
    let mut market = s.take_shared<Market>();
    let admin = s.take_from_sender<AdminCap>();
    primary::set_paused(&admin,&mut market,false,s.ctx());
    ts::return_shared(market);
    s.return_to_sender(admin);
    s.end();
}

#[test, expected_failure(abort_code = 5, location = primary)]
fun wrong_inventory_class() {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (a,b) = vectors::keys();
    primary::fixture_keys(&mut m,a,b);
    primary::set_paused(&cap,&mut m,false,s.ctx());
    let item = Tree { id: object::new(s.ctx()), serial: 42 };
    primary::approve_fixture(&mut m,object::id(&item),false);
    primary::list(&cap,&mut m,item,PRICE,true,clock::borrow(),s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    s.end();
}

#[test, expected_failure(abort_code = 3, location = primary)]
fun truncated_signature() {
    let mut s = start();
    offer(&mut s,PRICE,true);
    let (_,b) = vectors::signatures(PRICE,false);
    submit(&mut s,PRICE,option::none(),BUYER,0,60000,x"00",b);
    s.end();
}

#[test, expected_failure(abort_code = 7, location = primary)]
fun reused_nonce_on_second_original() {
    let mut s = start();
    offer(&mut s,PRICE,true);
    checkout(&mut s,PRICE,option::none());
    s.next_tx(ADMIN);
    offer(&mut s,PRICE,true);
    checkout(&mut s,PRICE,option::none());
    s.end();
}

#[test, expected_failure(abort_code = 6, location = primary)]
fun same_key_for_both_roles() {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (key,_) = vectors::keys();
    let (a,_) = vectors::proofs();
    primary::set_authority(&cap,&mut m,key,key,a,a,s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    s.end();
}

// Use real inventory signatures for the synthetic tree at transaction 1, index 0.
fun grant_one(m: &mut Market, cap: &AdminCap, original: address, ctx: &TxContext) {
    let (a,b) = vectors::grant1();
    primary::approve_inventory(cap,m,original,true,@0x1,1,0,60000,a,b,clock::borrow(),ctx);
}

fun inventory_case(mode: u8) {
    let mut s = start();
    let mut m = s.take_shared<Market>();
    let cap = s.take_from_sender<AdminCap>();
    let (key, verifier) = vectors::keys();
    primary::fixture_keys(&mut m,key,verifier);
    primary::set_paused(&cap,&mut m,false,s.ctx());
    let item = Tree { id: object::new(s.ctx()), serial: 42 };
    let original = object::id(&item).to_address();
    let (a,b) = vectors::grant1();
    let target = if (mode == 1) @0xd004b6085b247f51223ccccfa9a293496f1b0fe86ddfd3258632e7cc4df24ce0
        else if (mode == 2) @0xb else original;
    primary::approve_inventory(&cap,&mut m,target,mode != 3,if (mode == 4) @0x2 else @0x1,
        1,0,if (mode == 5) 86400001 else 60000,a,if (mode == 6) a else b,clock::borrow(),s.ctx());
    assert!(primary::next_sequence(&m,original) == 2, 95);
    if (mode == 14 || mode == 15) {
        primary::revoke_inventory(&cap,&mut m,original,1,s.ctx());
        if (mode == 15) {
            let (c,d) = vectors::grant2();
            primary::approve_inventory(&cap,&mut m,original,true,@0x1,2,0,60000,c,d,clock::borrow(),s.ctx());
            assert!(primary::next_sequence(&m,original) == 3, 96);
        };
    };
    if (mode == 7) grant_one(&mut m,&cap,original,s.ctx());
    if (mode == 8 || mode == 9 || mode == 10) {
        primary::revoke_inventory(&cap,&mut m,original,1,s.ctx());
        if (mode == 8) grant_one(&mut m,&cap,original,s.ctx());
        let (c,d) = vectors::grant2();
        primary::approve_inventory(&cap,&mut m,original,true,@0x1,2,0,60000,c,d,clock::borrow(),s.ctx());
        if (mode == 9) primary::revoke_inventory(&cap,&mut m,original,1,s.ctx());
    };
    if (mode == 11) {
        primary::set_paused(&cap,&mut m,true,s.ctx());
        primary::set_paused(&cap,&mut m,false,s.ctx());
    };
    primary::list(&cap,&mut m,item,PRICE,true,clock::borrow(),s.ctx());
    ts::return_shared(m);
    s.return_to_sender(cap);
    if (mode == 15) {
        checkout(&mut s, PRICE, option::some(REF));
        s.next_tx(BUYER);
        let purchased = s.take_from_sender<Tree>();
        assert!(object::id(&purchased).to_address() == original && purchased.serial == 42, 97);
        s.return_to_sender(purchased);
        received(&s, @0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f, 20000000000);
        received(&s, @0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08, 1250000000);
        received(&s, @0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6, 1375000000);
        received(&s, @0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1, 1375000000);
        received(&s, REF, 1000000000);
    };
    if (mode == 12) checkout(&mut s, PRICE, option::none());
    if (mode == 12 || mode == 13) {
        s.next_tx(ADMIN);
        let cap = s.take_from_sender<AdminCap>();
        let mut m = s.take_shared<Market>();
        if (mode == 13) primary::cancel(&cap,&mut m,s.take_shared<Listing<Tree>>(),s.ctx());
        let (c,d) = vectors::grant2();
        primary::approve_inventory(&cap,&mut m,original,true,@0x1,2,0,60000,c,d,clock::borrow(),s.ctx());
        ts::return_shared(m);
        s.return_to_sender(cap);
        if (mode == 13) {
            s.next_tx(ADMIN);
            let cap = s.take_from_sender<AdminCap>();
            let mut m = s.take_shared<Market>();
            primary::list(&cap,&mut m,s.take_from_sender<Tree>(),PRICE,true,clock::borrow(),s.ctx());
            ts::return_shared(m);
            s.return_to_sender(cap);
        };
    };
    s.end();
}

#[test]
fun runtime_admission() { inventory_case(0) }
#[test, expected_failure(abort_code = 5, location = primary)]
fun excluded_original() { inventory_case(1) }
#[test, expected_failure(abort_code = 6, location = primary)]
fun changed_original() { inventory_case(2) }
#[test, expected_failure(abort_code = 6, location = primary)]
fun changed_class() { inventory_case(3) }
#[test, expected_failure(abort_code = 6, location = primary)]
fun changed_evidence() { inventory_case(4) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun excessive_grant_lifetime() { inventory_case(5) }
#[test, expected_failure(abort_code = 6, location = primary)]
fun missing_verifier() { inventory_case(6) }
#[test, expected_failure(abort_code = 5, location = primary)]
fun duplicate_grant() { inventory_case(7) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun revoked_replay() { inventory_case(8) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun stale_revocation() { inventory_case(9) }
#[test]
fun fresh_after_revoke() { inventory_case(10) }
#[test, expected_failure(abort_code = 7, location = primary)]
fun stale_after_pause() { inventory_case(11) }
#[test, expected_failure(abort_code = 5, location = primary)]
fun sold_stays_blocked() { inventory_case(12) }
#[test]
fun relist_with_fresh_approval() { inventory_case(13) }

#[test, expected_failure(abort_code = 5, location = primary)]
fun revoked_grant_cannot_list() { inventory_case(14) }
#[test]
fun reapproved_referred_purchase() { inventory_case(15) }
