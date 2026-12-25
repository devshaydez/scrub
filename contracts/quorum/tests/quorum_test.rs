use scrub_common::{
    ChainlinkProxyError, ChainlinkRound, RedStonePriceData, ScrubError, Sep40Asset, Sep40PriceData,
};
use scrub_quorum::{Quorum, QuorumClient, QuorumConfig};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _},
    vec, Address, BytesN, Env, String, Vec, I256, U256,
};

// Mock oracles with settable behaviour via constructor args stored in instance.
#[contract]
pub struct MockReflector;
#[contractimpl]
impl MockReflector {
    pub fn __constructor(env: Env, price: i128, timestamp: u64, peg_price: i128) {
        env.storage()
            .instance()
            .set(&0u32, &(price, timestamp, peg_price));
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn lastprice(env: Env, asset: Sep40Asset) -> Option<Sep40PriceData> {
        let (price, timestamp, peg_price): (i128, u64, i128) =
            env.storage().instance().get(&0u32).unwrap();
        let is_usdc = matches!(asset, Sep40Asset::Other(ref sym) if *sym == soroban_sdk::Symbol::new(&env, "USDC"));
        Some(Sep40PriceData {
            price: if is_usdc { peg_price } else { price },
            timestamp,
        })
    }
}

#[contract]
pub struct MockRedStone;
#[contractimpl]
impl MockRedStone {
    pub fn __constructor(env: Env, price: u128, write_ms: u64, peg_price: u128) {
        env.storage()
            .instance()
            .set(&0u32, &(price, write_ms, peg_price));
    }
    pub fn read_price_data(env: Env, feed_ids: Vec<String>) -> Vec<RedStonePriceData> {
        let (price, write_ms, peg_price): (u128, u64, u128) =
            env.storage().instance().get(&0u32).unwrap();
        let price = if feed_ids.get(0) == Some(String::from_str(&env, "USDC")) {
            peg_price
        } else {
            price
        };
        vec![
            &env,
            RedStonePriceData {
                package_timestamp: write_ms,
                price: U256::from_u128(&env, price),
                write_timestamp: write_ms,
            },
        ]
    }
}

#[contract]
pub struct MockChainlink;
#[contractimpl]
impl MockChainlink {
    pub fn __constructor(env: Env, answer: i128, timestamp: u64) {
        env.storage().instance().set(&0u32, &(answer, timestamp));
    }
    pub fn latest_round(
        env: Env,
        _data_id: BytesN<32>,
        _decimals: u32,
    ) -> Result<ChainlinkRound, ChainlinkProxyError> {
        let (answer, timestamp): (i128, u64) = env.storage().instance().get(&0u32).unwrap();
        Ok(ChainlinkRound {
            round_id: 1,
            answer: I256::from_i128(&env, answer),
            timestamp,
        })
    }
}

const NOW: u64 = 1_800_000_000;
// BTC/USD valuation 45700.00 at 1e7 scale
const VALUATION: i128 = 457_000_000_000;

fn setup(
    env: &Env,
    reflector: (i128, u64),
    redstone: (u128, u64),
    chainlink: (i128, u64),
) -> QuorumClient<'_> {
    // Default peg: Reflector USDC 0.9999 (14 dec), RedStone USDC 0.9998 (8 dec)
    setup_peg(
        env,
        reflector,
        redstone,
        chainlink,
        99_990_000_000_000,
        99_980_000,
    )
}

fn setup_peg(
    env: &Env,
    reflector: (i128, u64),
    redstone: (u128, u64),
    chainlink: (i128, u64),
    reflector_peg: i128,
    redstone_peg: u128,
) -> QuorumClient<'_> {
    env.ledger().set_timestamp(NOW);
    let r = env.register(MockReflector, (reflector.0, reflector.1, reflector_peg));
    let rs = env.register(MockRedStone, (redstone.0, redstone.1, redstone_peg));
    let d = env.register(MockChainlink, chainlink);
    let admin = Address::generate(env);
    let cfg = QuorumConfig {
        reflector: r,
        redstone: rs,
        chainlink: d,
        chainlink_data_id: BytesN::from_array(env, &[7u8; 32]),
        dia: None,
        pyth_verifier: None,
        max_staleness_secs: 10_800,
        chainlink_max_staleness_secs: 90_000,
        max_deviation_bps: 50,
        peg_band_bps: 100,
        peg_max_staleness_secs: 43_200,
    };
    let guardian = Address::generate(env);
    let id = env.register(Quorum, (&admin, &guardian, &172_800u64, &cfg));
    QuorumClient::new(env, &id)
}

#[test]
fn quorum_passes_three_of_three() {
    let env = Env::default();
    // Reflector 45690 (14 dec), RedStone 45710 (8 dec), Chainlink 45705 (18 dec)
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
    );
    let (result, status) = client.read_quorum(&VALUATION);
    assert_eq!(status, 0);
    assert_eq!(result.agree_count, 3);
    assert_eq!(result.fresh_count, 3);
}

#[test]
fn quorum_passes_two_of_three_with_outlier() {
    let env = Env::default();
    // Chainlink outlier at 40000: outvoted
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (40_000_000_000_000_000_000_000, NOW - 30),
    );
    let (result, status) = client.read_quorum(&VALUATION);
    assert_eq!(status, 0);
    assert_eq!(result.agree_count, 2);
}

#[test]
fn quorum_fails_one_agrees() {
    let env = Env::default();
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_000_000_000_000, (NOW - 120) * 1000),
        (38_000_000_000_000_000_000_000, NOW - 30),
    );
    assert_eq!(client.read_quorum(&VALUATION).1, 2);
}

#[test]
fn quorum_fails_when_two_stale() {
    let env = Env::default();
    let old = NOW - 100_000;
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, old * 1000),
        (45_705_000_000_000_000_000_000, old),
    );
    assert_eq!(client.read_quorum(&VALUATION).1, 1);
}

#[test]
fn pyth_unconfigured_is_honest_error() {
    let env = Env::default();
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
    );
    assert_eq!(client.pyth_status(), soroban_sdk::symbol_short!("NOT_CONF"));
    let payload = soroban_sdk::Bytes::new(&env);
    assert_eq!(
        client.try_read_pyth(&payload),
        Err(Ok(ScrubError::PythNotConfigured))
    );
}

#[test]
fn peg_gate_blocks_depeg() {
    let env = Env::default();
    // Valuation quorum fine, but USDC at 0.95 on both peg readers.
    let client = setup_peg(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
        95_000_000_000_000,
        95_000_000,
    );
    let (result, status) = client.read_quorum(&VALUATION);
    assert_eq!(status, 3);
    assert_eq!(result.peg_agree_count, 0);
}

#[test]
fn peg_gate_blocks_single_reader_depeg() {
    let env = Env::default();
    // One peg reader at 0.98 (outside 0.99 band): fail closed.
    let client = setup_peg(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
        98_000_000_000_000,
        99_980_000,
    );
    let (result, status) = client.read_quorum(&VALUATION);
    assert_eq!(status, 3);
    assert_eq!(result.peg_agree_count, 1);
}

#[test]
fn admin_limits_bounded_and_two_step_transfer() {
    let env = Env::default();
    env.mock_all_auths();
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
    );
    assert_eq!(
        client.try_set_limits(&1, &50),
        Err(Ok(ScrubError::LimitOutOfBounds))
    );
    assert_eq!(
        client.try_set_limits(&10800, &501),
        Err(Ok(ScrubError::LimitOutOfBounds))
    );
    assert_eq!(
        client.try_set_peg_limits(&0, &43200),
        Err(Ok(ScrubError::LimitOutOfBounds))
    );
    // Tightening and restoring to baseline are instant.
    client.set_limits(&60, &50);
    client.set_limits(&10800, &50);
    client.set_peg_limits(&1, &43200);
    client.set_peg_limits(&100, &43200);
    // Loosening beyond baseline is timelocked, guardian can veto.
    assert_eq!(
        client.try_set_limits(&86400, &50),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    assert_eq!(
        client.try_set_peg_limits(&500, &43200),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    let change = client.propose_limits(&86400, &50);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    client.veto_admin_change(&change);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    // Admin rotation is timelocked and two-step: execution records the
    // pending admin, accept_admin() by the new admin completes it.
    assert_eq!(client.pending_admin(), None);
    assert_eq!(
        client.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    let new_admin = Address::generate(&env);
    let rotation = client.propose_admin(&new_admin);
    assert_eq!(
        client.try_execute_admin_change(&rotation),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&rotation);
    assert_eq!(client.pending_admin(), Some(new_admin.clone()));
    client.accept_admin();
    assert_eq!(client.pending_admin(), None);
    assert_eq!(
        client.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
}

#[test]
#[should_panic]
fn accept_admin_without_pending_auth_traps() {
    let env = Env::default();
    env.mock_all_auths();
    let client = setup(
        &env,
        (4_569_000_000_000_000_000, NOW - 60),
        (4_571_000_000_000, (NOW - 120) * 1000),
        (45_705_000_000_000_000_000_000, NOW - 30),
    );
    let new_admin = Address::generate(&env);
    let rotation = client.propose_admin(&new_admin);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&rotation);
    env.set_auths(&[]);
    client.accept_admin();
}

fn register_quorum_with(env: &Env, admin_delay_secs: u64, mutate: impl FnOnce(&mut QuorumConfig)) {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let guardian = Address::generate(env);
    let mut cfg = QuorumConfig {
        reflector: Address::generate(env),
        redstone: Address::generate(env),
        chainlink: Address::generate(env),
        chainlink_data_id: BytesN::from_array(env, &[7u8; 32]),
        dia: None,
        pyth_verifier: None,
        max_staleness_secs: 10_800,
        chainlink_max_staleness_secs: 90_000,
        max_deviation_bps: 50,
        peg_band_bps: 100,
        peg_max_staleness_secs: 43_200,
    };
    mutate(&mut cfg);
    env.register(Quorum, (&admin, &guardian, &admin_delay_secs, &cfg));
}

macro_rules! invalid_quorum_config_test {
    ($name:ident, $delay:expr, $mutate:expr) => {
        #[test]
        #[should_panic]
        fn $name() {
            let env = Env::default();
            register_quorum_with(&env, $delay, $mutate);
        }
    };
}

invalid_quorum_config_test!(
    constructor_rejects_short_staleness,
    172_800,
    |c: &mut QuorumConfig| { c.max_staleness_secs = 59 }
);
invalid_quorum_config_test!(
    constructor_rejects_long_staleness,
    172_800,
    |c: &mut QuorumConfig| { c.max_staleness_secs = 86_401 }
);
invalid_quorum_config_test!(
    constructor_rejects_zero_deviation,
    172_800,
    |c: &mut QuorumConfig| { c.max_deviation_bps = 0 }
);
invalid_quorum_config_test!(
    constructor_rejects_wide_deviation,
    172_800,
    |c: &mut QuorumConfig| { c.max_deviation_bps = 501 }
);
invalid_quorum_config_test!(
    constructor_rejects_zero_peg_band,
    172_800,
    |c: &mut QuorumConfig| { c.peg_band_bps = 0 }
);
invalid_quorum_config_test!(
    constructor_rejects_long_peg_staleness,
    172_800,
    |c: &mut QuorumConfig| { c.peg_max_staleness_secs = 172_801 }
);
invalid_quorum_config_test!(
    constructor_rejects_short_chainlink_staleness,
    172_800,
    |c: &mut QuorumConfig| { c.chainlink_max_staleness_secs = 59 }
);
invalid_quorum_config_test!(
    constructor_rejects_long_chainlink_staleness,
    172_800,
    |c: &mut QuorumConfig| { c.chainlink_max_staleness_secs = 604_801 }
);
invalid_quorum_config_test!(
    constructor_rejects_long_admin_delay,
    30 * 86_400 + 1,
    |_: &mut QuorumConfig| {}
);
