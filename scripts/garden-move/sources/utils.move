module battle_garden::utils {
    const EUseGuardedEntry: u64 = 1701;
    use sui::random::{Self, Random};

    public fun add_growth(arg0: u64, arg1: u64): u64 {
        clamp(arg0 + arg1, 0, 100)
    }

    public fun sub_growth(arg0: u64, arg1: u64): u64 {
        if (arg0 > arg1) {
            arg0 - arg1
        } else {
            0
        }
    }

    public fun clamp(arg0: u64, arg1: u64, arg2: u64): u64 {
        if (arg0 < arg1) {
            arg1
        } else if (arg0 > arg2) {
            arg2
        } else {
            arg0
        }
    }

    public fun clone_vec_u8(arg0: &vector<u8>): vector<u8> {
        let mut v0 = vector::empty<u8>();
        let mut i = 0;
        while (i < vector::length(arg0)) {
            vector::push_back(&mut v0, *vector::borrow(arg0, i));
            i = i + 1;
        };
        v0
    }

    public fun contains_u8(v: &vector<u8>, val: u8): bool {
        let mut i = 0;
        while (i < vector::length(v)) {
            if (*vector::borrow(v, i) == val) {
                return true
            };
            i = i + 1;
        };
        false
    }
    
    public fun eq_str(arg0: vector<u8>, arg1: vector<u8>): bool {
        if (vector::length(&arg0) != vector::length(&arg1)) {
            return false
        };
        let mut i = 0;
        while (i < vector::length(&arg0)) {
            if (*vector::borrow(&arg0, i) != *vector::borrow(&arg1, i)) {
                return false
            };
            i = i + 1;
        };
        true
    }
    // Preserve the previous ABI without exposing a composable random action.
    public fun miss(_arg0: &Random, _arg1: &mut TxContext, _arg2: u64): bool { abort EUseGuardedEntry }

    public(package) fun internal_miss(_arg0: &Random, _arg1: &mut TxContext, arg2: u64): bool {
        let mut rng = random::new_generator(_arg0, _arg1);
        random::generate_u64_in_range(&mut rng, 0, 99) < arg2
    }
    // Preserve the previous ABI without exposing a composable random action.
    public fun rand_inclusive(_arg0: &Random, _arg1: &mut TxContext, _arg2: u64, _arg3: u64): u64 { abort EUseGuardedEntry }

    public(package) fun internal_rand_inclusive(_arg0: &Random, _arg1: &mut TxContext, arg2: u64, arg3: u64): u64 {
        if (arg3 <= arg2) {
            return arg2
        };
        let mut rng = random::new_generator(_arg0, _arg1);
        random::generate_u64_in_range(&mut rng, arg2, arg3)
    }

    // ── NEW: TREE utility helpers ─────────────────────────────────────────────
    public fun min(a: u64, b: u64): u64 {
        if (a < b) { a } else { b }
    }

    #[test]
    fun probability_and_range_boundaries() {
        let mut scenario = sui::test_scenario::begin(@0x0);
        random::create_for_testing(sui::test_scenario::ctx(&mut scenario));
        sui::test_scenario::next_tx(&mut scenario, @0xa);
        let rng = sui::test_scenario::take_shared<Random>(&scenario);
        let ctx = sui::test_scenario::ctx(&mut scenario);
        assert!(!internal_miss(&rng, ctx, 0), 1);
        assert!(internal_miss(&rng, ctx, 100), 2);
        assert!(internal_rand_inclusive(&rng, ctx, 7, 7) == 7, 3);
        let mut i = 0;
        while (i < 32) {
            let n = internal_rand_inclusive(&rng, ctx, 8, 15);
            assert!(n >= 8 && n <= 15, 4);
            i = i + 1;
        };
        sui::test_scenario::return_shared(rng);
        sui::test_scenario::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = 1701, location = battle_garden::utils)]
    fun legacy_random_result_is_closed() {
        let mut scenario = sui::test_scenario::begin(@0x0);
        random::create_for_testing(sui::test_scenario::ctx(&mut scenario));
        sui::test_scenario::next_tx(&mut scenario, @0xa);
        let rng = sui::test_scenario::take_shared<Random>(&scenario);
        let _roll = miss(&rng, sui::test_scenario::ctx(&mut scenario), 50);
        sui::test_scenario::return_shared(rng);
        sui::test_scenario::end(scenario);
    }
}
