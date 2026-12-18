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
    pub fn __constructor(env: Env, price: i128, timestamp: u64) {
        env.storage().instance().set(&0u32, &(price, timestamp));
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn lastprice(env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        let (price, timestamp): (i128, u64) = env.storage().instance().get(&0u32).unwrap();
        Some(Sep40PriceData { price, timestamp })
    }
}

#[contract]
pub struct MockRedStone;
#[contractimpl]
impl MockRedStone {
    pub fn __constructor(env: Env, price: u128, write_ms: u64) {
        env.storage().instance().set(&0u32, &(price, write_ms));
    }
    pub fn read_price_data(env: Env, _feed_ids: Vec<String>) -> Vec<RedStonePriceData> {
        let (price, write_ms): (u128, u64) = env.storage().instance().get(&0u32).unwrap();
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
    env.ledger().set_timestamp(NOW);
    let r = env.register(MockReflector, reflector);
    let rs = env.register(MockRedStone, redstone);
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
    };
    let id = env.register(Quorum, (&admin, &cfg));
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
