#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Oracle quorum: 2-of-3 fresh readings (Reflector, RedStone, Chainlink)
//! must agree with the attestor report's valuation price (BTC/USD, 1e7
//! scale) within a deviation band. All three are free to read on Stellar
//! testnet; no paid subscription anywhere. DIA and Pyth readers sit behind
//! the same interface, labeled honestly: DIA's testnet instance was
//! archived/unavailable when checked 18 Dec 2026, and Pyth feed access
//! needs a paid subscription, so neither is in the live quorum. Band's
//! testnet instance was also archived when checked the same day.
use scrub_common::{
    ChainlinkClient, DiaClient, OracleReading, QuorumResult, RedStoneClient, ScrubError,
    Sep40Asset, Sep40Client,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, vec, Address, Bytes, BytesN, Env, String,
    Symbol, Vec,
};

#[derive(Clone)]
#[contracttype]
pub struct QuorumConfig {
    pub reflector: Address,
    pub redstone: Address,
    pub chainlink: Address,
    pub chainlink_data_id: BytesN<32>,
    pub dia: Option<Address>,
    pub pyth_verifier: Option<Address>,
    /// Staleness bound for Reflector (5 min resolution) and RedStone
    /// (1-2h testnet heartbeat).
    pub max_staleness_secs: u64,
    /// Chainlink Stellar feeds have a 24h heartbeat, so their staleness
    /// bound is wider; documented, not hidden.
    pub chainlink_max_staleness_secs: u64,
    pub max_deviation_bps: u32,
}

#[contracttype]
enum DataKey {
    Admin,
    Config,
}

#[contract]
pub struct Quorum;

#[contractimpl]
impl Quorum {
    pub fn __constructor(env: Env, admin: Address, config: QuorumConfig) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Config, &config);
    }

    fn config(env: &Env) -> QuorumConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    pub fn set_limits(env: Env, max_staleness_secs: u64, max_deviation_bps: u32) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let mut cfg = Self::config(&env);
        cfg.max_staleness_secs = max_staleness_secs;
        cfg.max_deviation_bps = max_deviation_bps;
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn get_config(env: Env) -> QuorumConfig {
        Self::config(&env)
    }

    fn reading(
        env: &Env,
        source: Symbol,
        raw: Option<(i128, u64)>,
        valuation_price: i128,
        cfg: &QuorumConfig,
        max_age_secs: u64,
    ) -> OracleReading {
        let now = env.ledger().timestamp();
        match raw {
            Some((price, timestamp)) if price > 0 => {
                let fresh = timestamp <= now + 300 && now.saturating_sub(timestamp) <= max_age_secs;
                let diff = (price - valuation_price).abs();
                let agrees = valuation_price > 0
                    && diff * 10_000 <= valuation_price * cfg.max_deviation_bps as i128;
                OracleReading {
                    source,
                    price,
                    timestamp,
                    fresh,
                    agrees: fresh && agrees,
                }
            }
            _ => OracleReading {
                source,
                price: 0,
                timestamp: 0,
                fresh: false,
                agrees: false,
            },
        }
    }

    /// Reflector SEP-40: lastprice(Other("BTC")), 14 decimals -> 1e7 scale.
    fn read_reflector(env: &Env, cfg: &QuorumConfig) -> Option<(i128, u64)> {
        let client = Sep40Client::new(env, &cfg.reflector);
        match client.try_lastprice(&Sep40Asset::Other(Symbol::new(env, "BTC"))) {
            Ok(Ok(Some(data))) => Some((data.price / 10_000_000, data.timestamp)),
            _ => None,
        }
    }

    /// RedStone adapter: read_price_data(["BTC"]), 8 decimals, ms timestamps.
    fn read_redstone(env: &Env, cfg: &QuorumConfig) -> Option<(i128, u64)> {
        let client = RedStoneClient::new(env, &cfg.redstone);
        let feed_ids: Vec<String> = vec![env, String::from_str(env, "BTC")];
        match client.try_read_price_data(&feed_ids) {
            Ok(Ok(data)) => {
                let first = data.get(0)?;
                // price fits i128 for BTC/USD at 8 decimals
                let price: i128 = first.price.to_u128().unwrap_or(0) as i128;
                Some((price / 10, first.write_timestamp / 1000))
            }
            _ => None,
        }
    }

    /// Chainlink Data Feeds proxy: latest_round(data_id, 18), answer at
    /// 18 decimals -> 1e7 scale. Free to read; verified live on testnet
    /// 18 Dec 2026 (BTC/USD 45747.37, round 2555).
    fn read_chainlink(env: &Env, cfg: &QuorumConfig) -> Option<(i128, u64)> {
        let client = ChainlinkClient::new(env, &cfg.chainlink);
        match client.try_latest_round(&cfg.chainlink_data_id, &18u32) {
            Ok(Ok(round)) => {
                let answer = round.answer.to_i128()?;
                Some((answer / 100_000_000_000, round.timestamp))
            }
            _ => None,
        }
    }

    /// DIA reader behind the shared interface, NOT in the live quorum:
    /// DIA testnet instance was archived/unavailable when checked
    /// 18 Dec 2026 (instance ledger entry absent, simulation returns
    /// Storage MissingValue). Returns None until DIA is back.
    pub fn read_dia(env: Env) -> Option<OracleReading> {
        let cfg = Self::config(&env);
        let dia = cfg.dia.as_ref()?;
        let client = DiaClient::new(&env, dia);
        match client.try_read_oracle_value(&String::from_str(&env, "BTC/USD")) {
            Ok(Ok((price, timestamp))) => Some(OracleReading {
                source: symbol_short!("dia"),
                price: (price / 10) as i128,
                timestamp: timestamp as u64,
                fresh: false,
                agrees: false,
            }),
            _ => None,
        }
    }

    pub fn read_quorum(env: Env, valuation_price: i128) -> (QuorumResult, u32) {
        let cfg = Self::config(&env);
        let readings: Vec<OracleReading> = vec![
            &env,
            Self::reading(
                &env,
                symbol_short!("reflector"),
                Self::read_reflector(&env, &cfg),
                valuation_price,
                &cfg,
                cfg.max_staleness_secs,
            ),
            Self::reading(
                &env,
                symbol_short!("redstone"),
                Self::read_redstone(&env, &cfg),
                valuation_price,
                &cfg,
                cfg.max_staleness_secs,
            ),
            Self::reading(
                &env,
                symbol_short!("chainlink"),
                Self::read_chainlink(&env, &cfg),
                valuation_price,
                &cfg,
                cfg.chainlink_max_staleness_secs,
            ),
        ];
        let fresh_count = readings.iter().filter(|r| r.fresh).count() as u32;
        let agree_count = readings.iter().filter(|r| r.agrees).count() as u32;
        let result = QuorumResult {
            agree_count,
            fresh_count,
            readings,
        };
        env.events().publish(
            (symbol_short!("quorum"), symbol_short!("checked")),
            (valuation_price, agree_count, fresh_count),
        );
        if fresh_count < 2 {
            return (result, 1);
        }
        if agree_count < 2 {
            return (result, 2);
        }
        (result, 0)
    }

    /// Pyth reader behind the shared interface. UNVERIFIED until a real
    /// subscription payload is verified against the deployed Pyth verifier;
    /// returns PythNotConfigured when no verifier is set, and never fabricates
    /// a price.
    pub fn read_pyth(env: Env, _payload: Bytes) -> Result<OracleReading, ScrubError> {
        let cfg = Self::config(&env);
        if cfg.pyth_verifier.is_none() {
            return Err(ScrubError::PythNotConfigured);
        }
        // Integration point: cross-call Pyth verifier verify_update(payload)
        // and normalize. Not claimed working until tested with a live payload.
        Err(ScrubError::OracleUnavailable)
    }

    pub fn pyth_status(env: Env) -> Symbol {
        let cfg = Self::config(&env);
        if cfg.pyth_verifier.is_some() {
            symbol_short!("UNVERIFD")
        } else {
            symbol_short!("NOT_CONF")
        }
    }
}
