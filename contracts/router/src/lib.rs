#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Scrub router. No stablecoin leaves the treasury unless reserves are
//! proven and oracles agree.
//!
//! Transaction 1 (submit_attestation): M-of-N distinct active attestors
//! sign the report with ML-DSA-65 + Groth16 reserves proof bound to the signed
//! report by its Poseidon commitment.
//! Transaction 2 (route): attestation fresh + treasurer ML-DSA-65 route
//! signature + nonce/expiry + policy limits + 2-of-3 oracle quorum on the
//! valuation price, only then the rail is called. CCTP settles the USDC;
//! Axelar and LayerZero message dispatch runs through separate adapter
//! contracts, and rails 1/2 here are no-funds dispatch stubs.
//!
//! Bad ML-DSA signatures trap in the host verifier (CAP-87); there is no
//! error code for them. Distinct errors cover contract-controlled checks.
//!
//! There is deliberately no admin withdraw. USDC held by the router can
//! only leave through `route` after every gate passes; an admin recovery
//! path, even paused and evented, would let one key drain the treasury
//! and break that claim. The cost is that USDC sent here is stuck if the
//! gates can never pass again, so fund only what is meant to be routed
//! (see docs/LIMITS.md).
use scrub_common::{
    report_message, route_message, verify_groth16, verify_ml_dsa_65, AttestorSig, CctpClient,
    Groth16Proof, QuorumClient, RegistryClient, Report, RouteRequest, ScrubError, VerificationKey,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token, Address, Bytes, BytesN, Env, Vec,
};

#[derive(Clone)]
#[contracttype]
pub struct RouterConfig {
    pub admin: Address,
    pub registry: Address,
    pub quorum: Address,
    pub treasurer_pk: BytesN<1952>,
    pub usdc_sac: Address,
    pub cctp_messenger: Address,
    pub vk: VerificationKey,
    pub max_route_amount: i128,
    pub attestation_ttl_secs: u64,
    /// Max CCTP fee in 7-decimal stroops, covering Circle Forwarding Service
    /// fee so nobody needs gas on the destination chain. Quote via
    /// GET iris-api-sandbox.circle.com/v2/burn/USDC/fees/27/<domain>?forward=true
    pub cctp_max_fee: i128,
    /// M-of-N attestor threshold: distinct active attestors that must sign
    /// the same report before an attestation is stored (2-of-3 deployed).
    pub attestor_threshold: u32,
}

#[derive(Clone)]
#[contracttype]
pub struct Attestation {
    pub attestor_id: u32,
    pub epoch: u64,
    pub valuation_price: i128,
    pub commitment: BytesN<32>,
    pub expires_at: u64,
}

#[derive(Clone)]
#[contracttype]
pub struct RouteRecord {
    pub attestation_id: BytesN<32>,
    pub amount: i128,
    pub dest_domain: u32,
    pub vault: BytesN<32>,
    pub rail: u32,
    pub transfer_id: BytesN<32>,
    pub timestamp: u64,
}

#[contracttype]
enum DataKey {
    Config,
    Paused,
    LastEpoch,
    Attestation(BytesN<32>),
    Nonce(u64),
    Route(BytesN<32>),
    AllowedDest(u32),
    AllowedVault(BytesN<32>),
}

#[contract]
pub struct Router;

#[contractimpl]
impl Router {
    pub fn __constructor(env: Env, config: RouterConfig) {
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::Paused, &false);
        // Epochs start at 1 and must strictly increase. last_epoch only
        // moves on a successful attestation, so a failed attempt does not
        // consume its epoch and an old report can never be replayed after
        // the attestation it produced has expired.
        env.storage().instance().set(&DataKey::LastEpoch, &0u64);
    }

    fn extend_ttl(env: &Env) {
        env.storage().instance().extend_ttl(100_000, 535_679);
    }
    fn config(env: &Env) -> RouterConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    fn require_admin(env: &Env) {
        Self::config(env).admin.require_auth();
        Self::extend_ttl(env);
    }

    fn is_paused(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    // ---- admin / circuit breaker / policy ----

    pub fn pause(env: Env) {
        Self::require_admin(&env);
        env.storage().instance().set(&DataKey::Paused, &true);
        env.events()
            .publish((symbol_short!("router"), symbol_short!("paused")), ());
    }

    pub fn unpause(env: Env) {
        Self::require_admin(&env);
        env.storage().instance().set(&DataKey::Paused, &false);
        env.events()
            .publish((symbol_short!("router"), symbol_short!("unpaused")), ());
    }

    pub fn paused(env: Env) -> bool {
        Self::is_paused(&env)
    }

    pub fn set_max_route_amount(env: Env, max_route_amount: i128) {
        Self::require_admin(&env);
        let mut cfg = Self::config(&env);
        cfg.max_route_amount = max_route_amount;
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn set_cctp_max_fee(env: Env, cctp_max_fee: i128) {
        Self::require_admin(&env);
        let mut cfg = Self::config(&env);
        cfg.cctp_max_fee = cctp_max_fee;
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn allow_destination(env: Env, dest_domain: u32, allowed: bool) {
        Self::require_admin(&env);
        env.storage()
            .persistent()
            .set(&DataKey::AllowedDest(dest_domain), &allowed);
    }

    pub fn allow_vault(env: Env, vault: BytesN<32>, allowed: bool) {
        Self::require_admin(&env);
        env.storage()
            .persistent()
            .set(&DataKey::AllowedVault(vault), &allowed);
    }

    pub fn rotate_treasurer(env: Env, new_treasurer_pk: BytesN<1952>) {
        Self::require_admin(&env);
        let mut cfg = Self::config(&env);
        cfg.treasurer_pk = new_treasurer_pk;
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events()
            .publish((symbol_short!("treasurer"), symbol_short!("rotated")), ());
    }

    // ---- transaction 1: attest ----

    pub fn submit_attestation(
        env: Env,
        signers: Vec<AttestorSig>,
        report: Report,
        proof: Groth16Proof,
        public_signals: Vec<BytesN<32>>,
    ) -> Result<BytesN<32>, ScrubError> {
        Self::extend_ttl(&env);
        if Self::is_paused(&env) {
            return Err(ScrubError::Paused);
        }
        let cfg = Self::config(&env);
        // Gate: M-of-N distinct active attestors sign the same report.
        if signers.len() < cfg.attestor_threshold {
            return Err(ScrubError::ThresholdNotMet);
        }
        let registry = RegistryClient::new(&env, &cfg.registry);
        for i in 0..signers.len() {
            let signer = signers.get(i).unwrap();
            for j in 0..i {
                if signers.get(j).unwrap().attestor_id == signer.attestor_id {
                    return Err(ScrubError::DuplicateSigner);
                }
            }
            if !registry.is_active(&signer.attestor_id, &signer.public_key) {
                env.events()
                    .publish((symbol_short!("gate"), symbol_short!("attestor")), false);
                return Err(ScrubError::AttestorInactive);
            }
            // ML-DSA-65 report signature. Traps on bad signature (CAP-87).
            let msg = report_message(&env, &report, signer.attestor_id);
            verify_ml_dsa_65(&env, &signer.public_key, &msg, &signer.signature);
        }
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("rep_sig")), true);
        let attestor_id = signers.get(0).unwrap().attestor_id;

        // Gate: epoch must strictly increase. A replayed or older report
        // is rejected even with valid signatures and a valid proof, so an
        // expired attestation cannot be refreshed by resubmitting it.
        if report.epoch <= Self::last_epoch(env.clone()) {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("epoch")), false);
            return Err(ScrubError::EpochReplay);
        }
        // Gate: on-chain reserve ratio floor. Attestors sign min_ratio_bps,
        // but the contract does not trust them to pick a sane floor:
        // reserves must cover at least 100% of liabilities (10000 bps).
        // Checked before the proof so a low floor fails by name even when
        // the proof itself is valid for that floor.
        if report.min_ratio_bps < 10_000 {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("ratio")), false);
            return Err(ScrubError::ReserveRatioTooLow);
        }

        // Public signals: [commitment, epoch, min_ratio_bps]
        if public_signals.len() != 3 {
            return Err(ScrubError::InvalidPublicSignals);
        }
        let mut epoch_bytes = [0u8; 32];
        epoch_bytes[24..].copy_from_slice(&report.epoch.to_be_bytes());
        let mut ratio_bytes = [0u8; 32];
        ratio_bytes[28..].copy_from_slice(&report.min_ratio_bps.to_be_bytes());
        if public_signals.get(0).unwrap() != report.commitment
            || public_signals.get(1).unwrap() != BytesN::from_array(&env, &epoch_bytes)
            || public_signals.get(2).unwrap() != BytesN::from_array(&env, &ratio_bytes)
        {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("commit")), false);
            return Err(ScrubError::CommitmentMismatch);
        }
        // Gate: Groth16 reserves proof, bound to the signed report commitment.
        if !verify_groth16(&env, &cfg.vk, &proof, &public_signals) {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("zk_proof")), false);
            return Err(ScrubError::BadProof);
        }
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("zk_proof")), true);

        let mut preimage = Bytes::from_slice(&env, b"SCRUB:ATTESTATION:");
        preimage.extend_from_slice(&report.commitment.to_array());
        preimage.extend_from_slice(&report.epoch.to_be_bytes());
        preimage.extend_from_slice(&attestor_id.to_be_bytes());
        let attestation_id = env.crypto().sha256(&preimage).to_bytes();
        let attestation = Attestation {
            attestor_id,
            epoch: report.epoch,
            valuation_price: report.valuation_price,
            commitment: report.commitment,
            expires_at: env.ledger().timestamp() + cfg.attestation_ttl_secs,
        };
        // Consume the epoch only now that every attestation gate passed.
        env.storage()
            .instance()
            .set(&DataKey::LastEpoch, &report.epoch);
        env.storage()
            .persistent()
            .set(&DataKey::Attestation(attestation_id.clone()), &attestation);
        env.storage().persistent().extend_ttl(
            &DataKey::Attestation(attestation_id.clone()),
            100_000,
            535_679,
        );
        env.events().publish(
            (symbol_short!("attest"), symbol_short!("stored")),
            attestation_id.clone(),
        );
        Ok(attestation_id)
    }

    /// Highest epoch accepted so far (0 before the first attestation).
    /// The next report must use a strictly greater epoch.
    pub fn last_epoch(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::LastEpoch)
            .unwrap_or(0)
    }

    pub fn get_attestation(env: Env, attestation_id: BytesN<32>) -> Option<Attestation> {
        env.storage()
            .persistent()
            .get(&DataKey::Attestation(attestation_id))
    }

    // ---- transaction 2: route ----

    pub fn route(
        env: Env,
        attestation_id: BytesN<32>,
        req: RouteRequest,
        treasurer_sig: BytesN<3309>,
    ) -> Result<BytesN<32>, ScrubError> {
        Self::extend_ttl(&env);
        if Self::is_paused(&env) {
            return Err(ScrubError::Paused);
        }
        let cfg = Self::config(&env);
        let now = env.ledger().timestamp();
        let attestation: Attestation = env
            .storage()
            .persistent()
            .get(&DataKey::Attestation(attestation_id.clone()))
            .ok_or(ScrubError::AttestationNotFound)?;
        if now > attestation.expires_at {
            return Err(ScrubError::AttestationExpired);
        }
        if env.storage().persistent().has(&DataKey::Nonce(req.nonce)) {
            return Err(ScrubError::NonceUsed);
        }
        if now > req.expiry {
            return Err(ScrubError::Expired);
        }
        // Gate: treasurer ML-DSA-65 authorization. Traps on bad signature.
        let msg = route_message(&env, &req, &attestation_id);
        verify_ml_dsa_65(&env, &cfg.treasurer_pk, &msg, &treasurer_sig);
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("route_sig")), true);

        if req.rail != 0 {
            return Err(ScrubError::RailNotAllowed);
        }
        // Gate: policy limits and allowlists.
        if req.amount <= 0 || req.amount > cfg.max_route_amount {
            return Err(ScrubError::PolicyLimit);
        }
        if req.amount % 10 != 0 {
            // CCTP uses 6 decimals, Stellar USDC 7: reject sub-1e-6 remainder
            // rather than silently stranding it.
            return Err(ScrubError::InvalidAmount);
        }
        let dest_allowed: bool = env
            .storage()
            .persistent()
            .get(&DataKey::AllowedDest(req.dest_domain))
            .unwrap_or(false);
        if !dest_allowed {
            return Err(ScrubError::DestinationNotAllowed);
        }
        let vault_allowed: bool = env
            .storage()
            .persistent()
            .get(&DataKey::AllowedVault(req.vault.clone()))
            .unwrap_or(false);
        if !vault_allowed {
            return Err(ScrubError::VaultNotAllowed);
        }
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("policy")), true);

        // Gate: 2-of-3 oracle quorum on the valuation price, plus USDC/USD peg gate.
        let quorum = QuorumClient::new(&env, &cfg.quorum);
        let (quorum_result, quorum_status) = quorum.read_quorum(&attestation.valuation_price);
        match quorum_status {
            0 => {}
            1 => return Err(ScrubError::StaleOracle),
            3 => return Err(ScrubError::PegBroken),
            _ => return Err(ScrubError::QuorumFailed),
        }
        env.events().publish(
            (symbol_short!("gate"), symbol_short!("quorum")),
            quorum_result.agree_count,
        );

        // All gates passed. Consume nonce before calling the rail.
        env.storage()
            .persistent()
            .set(&DataKey::Nonce(req.nonce), &true);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Nonce(req.nonce), 100_000, 535_679);
        let mut preimage = Bytes::from_slice(&env, b"SCRUB:ROUTE:");
        preimage.extend_from_slice(&attestation_id.to_array());
        preimage.extend_from_slice(&req.nonce.to_be_bytes());
        let route_id = env.crypto().sha256(&preimage).to_bytes();

        let transfer_id = match req.rail {
            0 => {
                // Real Circle CCTP burn on Stellar (domain 27). Router holds
                // USDC, approves the messenger, then deposit_for_burn.
                let usdc = token::Client::new(&env, &cfg.usdc_sac);
                let router_addr = env.current_contract_address();
                let expiry_ledger = env.ledger().sequence() + 1000;
                usdc.approve(
                    &router_addr,
                    &cfg.cctp_messenger,
                    &req.amount,
                    &expiry_ledger,
                );
                let messenger = CctpClient::new(&env, &cfg.cctp_messenger);
                // Circle Forwarding Service hook, version 0:
                // "cctp-forward" + zero bytes to 32. Circle submits the
                // destination mint and takes its fee from minted USDC.
                let mut hook = [0u8; 32];
                hook[..12].copy_from_slice(b"cctp-forward");
                messenger.deposit_for_burn_with_hook(
                    &router_addr,
                    &req.amount,
                    &req.dest_domain,
                    &req.vault,
                    &cfg.usdc_sac,
                    &BytesN::from_array(&env, &[0u8; 32]),
                    &cfg.cctp_max_fee,
                    &2000u32,
                    &Bytes::from_array(&env, &hook),
                );
                env.events().publish(
                    (symbol_short!("rail"), symbol_short!("cctp")),
                    (route_id.clone(), req.amount, req.dest_domain),
                );
                route_id.clone()
            }
            _ => return Err(ScrubError::RailNotAllowed),
        };

        let record = RouteRecord {
            attestation_id,
            amount: req.amount,
            dest_domain: req.dest_domain,
            vault: req.vault,
            rail: req.rail,
            transfer_id,
            timestamp: now,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Route(route_id.clone()), &record);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Route(route_id.clone()), 100_000, 535_679);
        env.events().publish(
            (symbol_short!("route"), symbol_short!("complete")),
            route_id.clone(),
        );
        Ok(route_id)
    }

    pub fn get_route(env: Env, route_id: BytesN<32>) -> Option<RouteRecord> {
        env.storage().persistent().get(&DataKey::Route(route_id))
    }

    pub fn nonce_used(env: Env, nonce: u64) -> bool {
        env.storage().persistent().has(&DataKey::Nonce(nonce))
    }
}
