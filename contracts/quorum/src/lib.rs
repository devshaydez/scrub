#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Oracle quorum: 2-of-3 fresh readings (Reflector, RedStone, Chainlink)
//! must agree with the attestor report's valuation price (BTC/USD, 1e7
//! scale) within a deviation band. All three are free to read on Stellar
//! testnet; no paid subscription anywhere. DIA reader code exists but is
//! never called by read_quorum and its configured instance is archived/gone;
//! Pyth is a stub that always errors (no client, paid subscription); Band
//! has no contract code. None is in the live quorum.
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
    /// USDC/USD peg gate: readings must sit within this band of 1.00
    /// (100 bps = 0.99 to 1.01) or the route fails closed.
    pub peg_band_bps: u32,
    /// Peg readings (Reflector + RedStone USDC/USD) may be older than the
    /// valuation readings: RedStone's testnet USDC feed updates slower
    /// than its BTC feed (measured ~5.6h old on 18 Dec 2026).
    pub peg_max_staleness_secs: u64,
}

/// Pending loosening change. kind: 1 valuation limits, 2 peg limits,
/// 3 admin rotation, 4 guardian rotation.
#[derive(Clone)]
#[contracttype]
pub struct AdminChange {
    pub kind: u32,
    pub max_staleness_secs: u64,
    pub max_deviation_bps: u32,
    pub peg_band_bps: u32,
    pub peg_max_staleness_secs: u64,
    pub new_address: Option<Address>,
    pub proposed_at: u64,
    pub execute_after: u64,
}

#[contracttype]
enum DataKey {
    Admin,
    PendingAdmin,
    Guardian,
    AdminDelay,
    Config,
    Baseline,
    NextAdminChangeId,
    AdminChange(u64),
}

#[contract]
pub struct Quorum;

#[contractimpl]
impl Quorum {
    pub fn __constructor(
        env: Env,
        admin: Address,
        guardian: Address,
        admin_delay_secs: u64,
        config: QuorumConfig,
    ) {
        // Deploy-time config must satisfy the same bounds the admin
        // setters enforce, so a bad deploy cannot start outside them.
        Self::check_limits(config.max_staleness_secs, config.max_deviation_bps).expect(
            "invalid quorum config: max_staleness_secs must be 60..=86400 and max_deviation_bps 1..=500",
        );
        Self::check_peg_limits(config.peg_band_bps, config.peg_max_staleness_secs).expect(
            "invalid quorum config: peg_band_bps must be 1..=500 and peg_max_staleness_secs 60..=172800",
        );
        assert!(
            (60..=604_800).contains(&config.chainlink_max_staleness_secs),
            "invalid quorum config: chainlink_max_staleness_secs must be 60..=604800"
        );
        assert!(
            admin_delay_secs <= 30 * 86_400,
            "invalid quorum config: admin_delay_secs must be 0..=2592000 (30 days)"
        );
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Guardian, &guardian);
        env.storage()
            .instance()
            .set(&DataKey::AdminDelay, &admin_delay_secs);
        env.storage().instance().set(&DataKey::Config, &config);
        // Deploy baseline: tightening, or restoring up to baseline, is
        // instant. Loosening beyond baseline is timelocked, so a stolen
        // admin key cannot widen staleness/deviation/peg bands at once.
        env.storage().instance().set(&DataKey::Baseline, &config);
        env.storage()
            .instance()
            .set(&DataKey::NextAdminChangeId, &1u64);
    }

    fn config(env: &Env) -> QuorumConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    fn require_admin(env: &Env) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().extend_ttl(100_000, 535_679);
    }

    fn propose(env: &Env, mut change: AdminChange) -> u64 {
        let delay: u64 = env.storage().instance().get(&DataKey::AdminDelay).unwrap();
        let now = env.ledger().timestamp();
        change.proposed_at = now;
        change.execute_after = now + delay;
        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextAdminChangeId)
            .unwrap_or(1);
        env.storage()
            .persistent()
            .set(&DataKey::AdminChange(id), &change);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::AdminChange(id), 100_000, 535_679);
        env.storage()
            .instance()
            .set(&DataKey::NextAdminChangeId, &(id + 1));
        env.events().publish(
            (symbol_short!("adminchg"), symbol_short!("proposed")),
            (id, change.kind, change.execute_after),
        );
        id
    }

    fn blank(kind: u32) -> AdminChange {
        AdminChange {
            kind,
            max_staleness_secs: 0,
            max_deviation_bps: 0,
            peg_band_bps: 0,
            peg_max_staleness_secs: 0,
            new_address: None,
            proposed_at: 0,
            execute_after: 0,
        }
    }

    pub fn get_admin_change(env: Env, id: u64) -> Option<AdminChange> {
        env.storage().persistent().get(&DataKey::AdminChange(id))
    }

    /// Guardian veto: separate guardian key deletes a pending change.
    pub fn veto_admin_change(env: Env, id: u64) -> Result<(), ScrubError> {
        let guardian: Address = env.storage().instance().get(&DataKey::Guardian).unwrap();
        guardian.require_auth();
        if !env.storage().persistent().has(&DataKey::AdminChange(id)) {
            return Err(ScrubError::AdminChangeNotFound);
        }
        env.storage().persistent().remove(&DataKey::AdminChange(id));
        env.events()
            .publish((symbol_short!("adminchg"), symbol_short!("vetoed")), id);
        Ok(())
    }

    pub fn cancel_admin_change(env: Env, id: u64) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        if !env.storage().persistent().has(&DataKey::AdminChange(id)) {
            return Err(ScrubError::AdminChangeNotFound);
        }
        env.storage().persistent().remove(&DataKey::AdminChange(id));
        env.events()
            .publish((symbol_short!("adminchg"), symbol_short!("cancelled")), id);
        Ok(())
    }

    pub fn execute_admin_change(env: Env, id: u64) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        let change: AdminChange = env
            .storage()
            .persistent()
            .get(&DataKey::AdminChange(id))
            .ok_or(ScrubError::AdminChangeNotFound)?;
        if env.ledger().timestamp() < change.execute_after {
            return Err(ScrubError::AdminChangeTooEarly);
        }
        env.storage().persistent().remove(&DataKey::AdminChange(id));
        let mut cfg = Self::config(&env);
        match change.kind {
            1 => {
                cfg.max_staleness_secs = change.max_staleness_secs;
                cfg.max_deviation_bps = change.max_deviation_bps;
            }
            2 => {
                cfg.peg_band_bps = change.peg_band_bps;
                cfg.peg_max_staleness_secs = change.peg_max_staleness_secs;
            }
            // Admin rotation is two-step: execution only records the
            // pending admin; the new admin must accept_admin() with its
            // own authorization before it replaces the current admin.
            3 => env
                .storage()
                .instance()
                .set(&DataKey::PendingAdmin, &change.new_address.unwrap()),
            4 => env
                .storage()
                .instance()
                .set(&DataKey::Guardian, &change.new_address.unwrap()),
            _ => return Err(ScrubError::AdminChangeNotFound),
        }
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish(
            (symbol_short!("adminchg"), symbol_short!("executed")),
            (id, change.kind),
        );
        Ok(())
    }

    fn check_limits(max_staleness_secs: u64, max_deviation_bps: u32) -> Result<(), ScrubError> {
        if !(60..=86_400).contains(&max_staleness_secs) || !(1..=500).contains(&max_deviation_bps) {
            return Err(ScrubError::LimitOutOfBounds);
        }
        Ok(())
    }

    /// Instant only at or tighter than the deploy baseline.
    pub fn set_limits(
        env: Env,
        max_staleness_secs: u64,
        max_deviation_bps: u32,
    ) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        Self::check_limits(max_staleness_secs, max_deviation_bps)?;
        let baseline: QuorumConfig = env.storage().instance().get(&DataKey::Baseline).unwrap();
        if max_staleness_secs > baseline.max_staleness_secs
            || max_deviation_bps > baseline.max_deviation_bps
        {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        let mut cfg = Self::config(&env);
        cfg.max_staleness_secs = max_staleness_secs;
        cfg.max_deviation_bps = max_deviation_bps;
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish(
            (symbol_short!("quorum"), symbol_short!("limits")),
            (max_staleness_secs, max_deviation_bps),
        );
        Ok(())
    }

    pub fn propose_limits(
        env: Env,
        max_staleness_secs: u64,
        max_deviation_bps: u32,
    ) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        Self::check_limits(max_staleness_secs, max_deviation_bps)?;
        let mut change = Self::blank(1);
        change.max_staleness_secs = max_staleness_secs;
        change.max_deviation_bps = max_deviation_bps;
        Ok(Self::propose(&env, change))
    }

    fn check_peg_limits(peg_band_bps: u32, peg_max_staleness_secs: u64) -> Result<(), ScrubError> {
        if !(1..=500).contains(&peg_band_bps) || !(60..=172_800).contains(&peg_max_staleness_secs) {
            return Err(ScrubError::LimitOutOfBounds);
        }
        Ok(())
    }

    /// Instant only at or tighter than the deploy baseline.
    pub fn set_peg_limits(
        env: Env,
        peg_band_bps: u32,
        peg_max_staleness_secs: u64,
    ) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        Self::check_peg_limits(peg_band_bps, peg_max_staleness_secs)?;
        let baseline: QuorumConfig = env.storage().instance().get(&DataKey::Baseline).unwrap();
        if peg_band_bps > baseline.peg_band_bps
            || peg_max_staleness_secs > baseline.peg_max_staleness_secs
        {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        let mut cfg = Self::config(&env);
        cfg.peg_band_bps = peg_band_bps;
        cfg.peg_max_staleness_secs = peg_max_staleness_secs;
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish(
            (symbol_short!("quorum"), symbol_short!("peglimits")),
            (peg_band_bps, peg_max_staleness_secs),
        );
        Ok(())
    }

    pub fn propose_peg_limits(
        env: Env,
        peg_band_bps: u32,
        peg_max_staleness_secs: u64,
    ) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        Self::check_peg_limits(peg_band_bps, peg_max_staleness_secs)?;
        let mut change = Self::blank(2);
        change.peg_band_bps = peg_band_bps;
        change.peg_max_staleness_secs = peg_max_staleness_secs;
        Ok(Self::propose(&env, change))
    }

    /// Admin rotation is timelocked and guardian-vetoable, and
    /// two-step: after execute_admin_change records the pending admin,
    /// the new admin must accept_admin() to take over.
    pub fn propose_admin(env: Env, new_admin: Address) -> u64 {
        Self::require_admin(&env);
        let mut change = Self::blank(3);
        change.new_address = Some(new_admin);
        Self::propose(&env, change)
    }

    /// Second step of admin rotation: only the pending admin recorded
    /// by execute_admin_change can accept, proving the new admin key
    /// is live before the old admin is replaced. Executing a newer
    /// rotation overwrites any unaccepted pending admin.
    pub fn accept_admin(env: Env) -> Result<(), ScrubError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(ScrubError::AdminChangeNotFound)?;
        pending.require_auth();
        env.storage().instance().extend_ttl(100_000, 535_679);
        env.storage().instance().set(&DataKey::Admin, &pending);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        env.events().publish(
            (symbol_short!("adminchg"), symbol_short!("accepted")),
            pending,
        );
        Ok(())
    }

    pub fn pending_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::PendingAdmin)
    }

    pub fn propose_guardian_rotation(env: Env, new_guardian: Address) -> u64 {
        Self::require_admin(&env);
        let mut change = Self::blank(4);
        change.new_address = Some(new_guardian);
        Self::propose(&env, change)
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

    /// Reflector SEP-40: lastprice(Other(asset)), 14 decimals -> 1e7 scale.
    fn read_reflector(env: &Env, cfg: &QuorumConfig) -> Option<(i128, u64)> {
        Self::read_reflector_asset(env, cfg, "BTC")
    }

    fn read_reflector_asset(env: &Env, cfg: &QuorumConfig, asset: &str) -> Option<(i128, u64)> {
        let client = Sep40Client::new(env, &cfg.reflector);
        match client.try_lastprice(&Sep40Asset::Other(Symbol::new(env, asset))) {
            Ok(Ok(Some(data))) => Some((data.price / 10_000_000, data.timestamp)),
            _ => None,
        }
    }

    /// RedStone adapter: read_price_data([feed]), 8 decimals, ms timestamps.
    fn read_redstone(env: &Env, cfg: &QuorumConfig) -> Option<(i128, u64)> {
        Self::read_redstone_feed(env, cfg, "BTC")
    }

    fn read_redstone_feed(env: &Env, cfg: &QuorumConfig, feed: &str) -> Option<(i128, u64)> {
        let client = RedStoneClient::new(env, &cfg.redstone);
        let feed_ids: Vec<String> = vec![env, String::from_str(env, feed)];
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

    /// USDC/USD peg reading at 1e7 scale: fresh within the peg staleness
    /// bound and inside the peg band around 1.00.
    fn peg_reading(
        env: &Env,
        source: Symbol,
        raw: Option<(i128, u64)>,
        cfg: &QuorumConfig,
    ) -> OracleReading {
        let now = env.ledger().timestamp();
        match raw {
            Some((price, timestamp)) if price > 0 => {
                let fresh = timestamp <= now + 300
                    && now.saturating_sub(timestamp) <= cfg.peg_max_staleness_secs;
                let diff = (price - 10_000_000i128).abs();
                let in_band = diff * 10_000 <= 10_000_000i128 * cfg.peg_band_bps as i128;
                OracleReading {
                    source,
                    price,
                    timestamp,
                    fresh,
                    agrees: fresh && in_band,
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

    pub fn read_quorum(env: Env, valuation_price: i128) -> (QuorumResult, u32) {
        env.storage().instance().extend_ttl(100_000, 535_679);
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
        // Stablecoin peg gate: USDC/USD from every free reader that serves
        // it (Reflector + RedStone; Chainlink has no USDC/USD testnet feed
        // found). Both must be fresh and inside the peg band, else fail
        // closed with status 3 (PegBroken in the router).
        let peg_readings: Vec<OracleReading> = vec![
            &env,
            Self::peg_reading(
                &env,
                symbol_short!("reflector"),
                Self::read_reflector_asset(&env, &cfg, "USDC"),
                &cfg,
            ),
            Self::peg_reading(
                &env,
                symbol_short!("redstone"),
                Self::read_redstone_feed(&env, &cfg, "USDC"),
                &cfg,
            ),
        ];
        let peg_agree_count = peg_readings.iter().filter(|r| r.agrees).count() as u32;
        let result = QuorumResult {
            agree_count,
            fresh_count,
            readings,
            peg_agree_count,
            peg_readings,
        };
        env.events().publish(
            (symbol_short!("quorum"), symbol_short!("checked")),
            (valuation_price, agree_count, fresh_count, peg_agree_count),
        );
        if fresh_count < 2 {
            return (result, 1);
        }
        if agree_count < 2 {
            return (result, 2);
        }
        if peg_agree_count < 2 {
            return (result, 3);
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
