#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Scrub router. No stablecoin leaves the treasury unless reserves are
//! proven and oracles agree.
//!
//! Transaction 1 (submit_attestation): M-of-N distinct active attestors
//! sign the report with ML-DSA-65 + Groth16 reserves proof bound to the signed
//! report by its Poseidon commitment.
//! Transaction 2 (route): attestation is the latest epoch (a newer epoch
//! revokes every older attestation), fresh, and inside its proved total
//! cap + treasurer ML-DSA-65 route signature + nonce/expiry + policy
//! limits + 2-of-3 oracle quorum on the
//! valuation price, only then the rail is called. CCTP settles the USDC;
//! Axelar and LayerZero message dispatch runs through separate adapter
//! contracts, and rails 1/2 here are no-funds dispatch stubs.
//!
//! Bad ML-DSA signatures trap in the host verifier (CAP-87); there is no
//! error code for them. Distinct errors cover contract-controlled checks.
//!
//! Recovery is the one named exception to the gate claim. There is no
//! instant or single-key withdraw: the admin (a multisig account in
//! production) proposes a recovery, a public timelock delay must pass,
//! and execution still needs admin authorization plus the treasurer's
//! ML-DSA-65 signature over the exact stored proposal. Either side can
//! stop it before execution by cancelling (admin) or withholding the
//! treasurer signature. Every step emits an event.
use scrub_common::{
    recovery_message, report_message, route_message, treasurer_possession_message, verify_groth16,
    verify_ml_dsa_65, AttestorSig, CctpClient, Groth16Proof, QuorumClient, RegistryClient, Report,
    RouteRequest, ScrubError, VerificationKey,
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
    /// Public delay between proposing and executing a recovery withdraw.
    /// Set at deploy and immutable: production should use days, so a
    /// compromised admin or treasurer key cannot drain instantly and
    /// operators have time to cancel.
    pub recovery_delay_secs: u64,
    /// Separate guardian account. Its only power is vetoing pending
    /// admin changes (and it cannot propose, execute or move funds), so
    /// a stolen admin key cannot override the veto.
    pub guardian: Address,
    /// Public delay before a loosening admin change can execute:
    /// treasurer rotation, cap/fee raises above the deploy baseline,
    /// new destinations/vaults, admin or guardian rotation. Tightening
    /// (pause, lower caps, removing allowlist entries) stays instant.
    pub admin_delay_secs: u64,
    /// Destination domain and vault allowlisted at deploy. Adding any
    /// other destination or vault is a timelocked admin change.
    pub initial_dest_domain: u32,
    pub initial_vault: BytesN<32>,
    /// On-chain reserve check, fixed at deploy with no admin change path:
    /// at route time the reserve account must hold enough of this token,
    /// priced by the oracle quorum, to cover max_total_amount x min_ratio.
    /// Deployed with Circle USDC, an externally issued asset, priced by
    /// the fresh USDC/USD peg readings.
    pub reserve_token: Address,
    pub reserve_account: Address,
    pub reserve_decimals: u32,
}

/// A pending loosening change. kind: 1 treasurer rotation, 2 cap raise,
/// 3 CCTP fee raise, 4 allow destination, 5 allow vault, 6 admin
/// rotation, 7 guardian rotation.
#[derive(Clone)]
#[contracttype]
pub struct AdminChange {
    pub kind: u32,
    pub treasurer_pk: Option<BytesN<1952>>,
    pub amount: i128,
    pub dest_domain: u32,
    pub vault: Option<BytesN<32>>,
    pub new_address: Option<Address>,
    pub proposed_at: u64,
    pub execute_after: u64,
}

#[derive(Clone)]
#[contracttype]
pub struct RecoveryProposal {
    pub recipient: Address,
    pub amount: i128,
    pub proposed_at: u64,
    pub execute_after: u64,
}

#[derive(Clone)]
#[contracttype]
pub struct Attestation {
    pub attestor_id: u32,
    pub epoch: u64,
    pub valuation_price: i128,
    pub commitment: BytesN<32>,
    pub expires_at: u64,
    /// Proved ceiling on the aggregate routed against this attestation.
    pub max_total_amount: i128,
    /// Signed reserve ratio floor, rechecked against the live on-chain
    /// reserve balance at route time.
    pub min_ratio_bps: u32,
    /// Aggregate already routed against it. Never exceeds the cap.
    pub routed_total: i128,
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

/// Hard ceiling for max_route_amount: 10,000 USDC in 7-decimal stroops.
/// No admin change, instant or timelocked, can raise the cap above it.
const MAX_ROUTE_AMOUNT_CAP: i128 = 100_000_000_000;
/// Hard ceiling for cctp_max_fee: 1 USDC in 7-decimal stroops.
const MAX_CCTP_FEE: i128 = 10_000_000;
const MAX_DELAY_SECS: u64 = 30 * 86_400;

#[contracttype]
enum DataKey {
    Config,
    PendingAdmin,
    Paused,
    LastEpoch,
    Attestation(BytesN<32>),
    Nonce(u64),
    Route(BytesN<32>),
    AllowedDest(u32),
    AllowedVault(BytesN<32>),
    NextRecoveryId,
    Recovery(u64),
    BaselineCap,
    BaselineFee,
    NextAdminChangeId,
    AdminChange(u64),
}

#[contract]
pub struct Router;

#[contractimpl]
impl Router {
    pub fn __constructor(env: Env, config: RouterConfig) {
        // Deploy-time config must satisfy the same bounds the admin
        // setters enforce, so a bad deploy cannot start outside them.
        assert!(
            (1..=MAX_ROUTE_AMOUNT_CAP).contains(&config.max_route_amount),
            "invalid router config: max_route_amount must be 1..=100000000000 (10000 USDC)"
        );
        assert!(
            (0..=MAX_CCTP_FEE).contains(&config.cctp_max_fee),
            "invalid router config: cctp_max_fee must be 0..=10000000 (1 USDC)"
        );
        assert!(
            (1..=10).contains(&config.attestor_threshold),
            "invalid router config: attestor_threshold must be 1..=10"
        );
        assert!(
            config.recovery_delay_secs <= MAX_DELAY_SECS,
            "invalid router config: recovery_delay_secs must be 0..=2592000 (30 days)"
        );
        assert!(
            config.admin_delay_secs <= MAX_DELAY_SECS,
            "invalid router config: admin_delay_secs must be 0..=2592000 (30 days)"
        );
        assert!(
            config.reserve_decimals <= 18,
            "invalid router config: reserve_decimals must be 0..=18"
        );
        assert!(
            (60..=MAX_DELAY_SECS).contains(&config.attestation_ttl_secs),
            "invalid router config: attestation_ttl_secs must be 60..=2592000 (30 days)"
        );
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::Paused, &false);
        // Epochs start at 1 and must strictly increase. last_epoch only
        // moves on a successful attestation, so a failed attempt does not
        // consume its epoch and an old report can never be replayed after
        // the attestation it produced has expired.
        env.storage().instance().set(&DataKey::LastEpoch, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::NextRecoveryId, &1u64);
        env.storage()
            .instance()
            .set(&DataKey::NextAdminChangeId, &1u64);
        // Deploy baseline: tightening to at most these values is instant;
        // loosening beyond them needs a timelocked proposal.
        env.storage()
            .instance()
            .set(&DataKey::BaselineCap, &config.max_route_amount);
        env.storage()
            .instance()
            .set(&DataKey::BaselineFee, &config.cctp_max_fee);
        env.storage()
            .persistent()
            .set(&DataKey::AllowedDest(config.initial_dest_domain), &true);
        Self::extend_allowlist_ttl(&env, &DataKey::AllowedDest(config.initial_dest_domain));
        env.storage()
            .persistent()
            .set(&DataKey::AllowedVault(config.initial_vault.clone()), &true);
        Self::extend_allowlist_ttl(&env, &DataKey::AllowedVault(config.initial_vault.clone()));
    }

    /// Allowlist entries are persistent and must not archive away:
    /// extend on write and on read in route(). Caller must only pass a
    /// key that exists (extend_ttl traps on a missing entry).
    fn extend_allowlist_ttl(env: &Env, key: &DataKey) {
        env.storage().persistent().extend_ttl(key, 100_000, 535_679);
    }

    fn check_max_route_amount(max_route_amount: i128) -> Result<(), ScrubError> {
        if !(1..=MAX_ROUTE_AMOUNT_CAP).contains(&max_route_amount) {
            return Err(ScrubError::LimitOutOfBounds);
        }
        Ok(())
    }

    fn check_cctp_max_fee(cctp_max_fee: i128) -> Result<(), ScrubError> {
        if !(0..=MAX_CCTP_FEE).contains(&cctp_max_fee) {
            return Err(ScrubError::LimitOutOfBounds);
        }
        Ok(())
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

    fn propose_change(env: &Env, mut change: AdminChange) -> u64 {
        let cfg = Self::config(env);
        let now = env.ledger().timestamp();
        change.proposed_at = now;
        change.execute_after = now + cfg.admin_delay_secs;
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

    fn blank_change(kind: u32) -> AdminChange {
        AdminChange {
            kind,
            treasurer_pk: None,
            amount: 0,
            dest_domain: 0,
            vault: None,
            new_address: None,
            proposed_at: 0,
            execute_after: 0,
        }
    }

    pub fn get_admin_change(env: Env, id: u64) -> Option<AdminChange> {
        env.storage().persistent().get(&DataKey::AdminChange(id))
    }

    /// Guardian veto: the separate guardian key deletes a pending
    /// loosening change. The guardian cannot propose or execute, and
    /// the admin cannot override a veto; it would have to propose
    /// again and wait out a fresh delay under public view.
    pub fn veto_admin_change(env: Env, id: u64) -> Result<(), ScrubError> {
        Self::config(&env).guardian.require_auth();
        Self::extend_ttl(&env);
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

    /// Execute a loosening change after the public delay. Admin only;
    /// a vetoed or cancelled proposal no longer exists, so the
    /// rotate-propose-wait-execute attack fails with
    /// AdminChangeNotFound even after waiting out the delay.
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
        // Re-check amount bounds at execution time, before removing the
        // proposal, so an out-of-bounds change stays pending for veto
        // or cancellation instead of executing.
        match change.kind {
            2 => Self::check_max_route_amount(change.amount)?,
            3 => Self::check_cctp_max_fee(change.amount)?,
            _ => {}
        }
        env.storage().persistent().remove(&DataKey::AdminChange(id));
        let mut cfg = Self::config(&env);
        match change.kind {
            1 => cfg.treasurer_pk = change.treasurer_pk.unwrap(),
            2 => cfg.max_route_amount = change.amount,
            3 => cfg.cctp_max_fee = change.amount,
            4 => {
                env.storage()
                    .persistent()
                    .set(&DataKey::AllowedDest(change.dest_domain), &true);
                Self::extend_allowlist_ttl(&env, &DataKey::AllowedDest(change.dest_domain));
            }
            5 => {
                let vault = change.vault.unwrap();
                env.storage()
                    .persistent()
                    .set(&DataKey::AllowedVault(vault.clone()), &true);
                Self::extend_allowlist_ttl(&env, &DataKey::AllowedVault(vault));
            }
            // Admin rotation is two-step: execution only records the
            // pending admin; the new admin must accept_admin() with its
            // own authorization before it replaces the current admin.
            6 => env
                .storage()
                .instance()
                .set(&DataKey::PendingAdmin, &change.new_address.unwrap()),
            7 => cfg.guardian = change.new_address.unwrap(),
            _ => return Err(ScrubError::AdminChangeNotFound),
        }
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish(
            (symbol_short!("adminchg"), symbol_short!("executed")),
            (id, change.kind),
        );
        Ok(())
    }

    /// Instant only when tightening or restoring up to the deploy
    /// baseline. Raising the cap above baseline is timelocked.
    pub fn set_max_route_amount(env: Env, max_route_amount: i128) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        Self::check_max_route_amount(max_route_amount)?;
        let baseline: i128 = env.storage().instance().get(&DataKey::BaselineCap).unwrap();
        if max_route_amount > baseline {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        let mut cfg = Self::config(&env);
        cfg.max_route_amount = max_route_amount;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Ok(())
    }

    pub fn propose_max_route_amount(env: Env, max_route_amount: i128) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        Self::check_max_route_amount(max_route_amount)?;
        let mut change = Self::blank_change(2);
        change.amount = max_route_amount;
        Ok(Self::propose_change(&env, change))
    }

    pub fn set_cctp_max_fee(env: Env, cctp_max_fee: i128) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        Self::check_cctp_max_fee(cctp_max_fee)?;
        let baseline: i128 = env.storage().instance().get(&DataKey::BaselineFee).unwrap();
        if cctp_max_fee > baseline {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        let mut cfg = Self::config(&env);
        cfg.cctp_max_fee = cctp_max_fee;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Ok(())
    }

    pub fn propose_cctp_max_fee(env: Env, cctp_max_fee: i128) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        Self::check_cctp_max_fee(cctp_max_fee)?;
        let mut change = Self::blank_change(3);
        change.amount = cctp_max_fee;
        Ok(Self::propose_change(&env, change))
    }

    /// Removing a destination is instant; adding one is timelocked.
    pub fn allow_destination(env: Env, dest_domain: u32, allowed: bool) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        if allowed {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        env.storage()
            .persistent()
            .set(&DataKey::AllowedDest(dest_domain), &false);
        Self::extend_allowlist_ttl(&env, &DataKey::AllowedDest(dest_domain));
        Ok(())
    }

    pub fn propose_allow_destination(env: Env, dest_domain: u32) -> u64 {
        Self::require_admin(&env);
        let mut change = Self::blank_change(4);
        change.dest_domain = dest_domain;
        Self::propose_change(&env, change)
    }

    /// Removing a vault is instant; adding one is timelocked.
    pub fn allow_vault(env: Env, vault: BytesN<32>, allowed: bool) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        if allowed {
            return Err(ScrubError::AdminChangeTimelocked);
        }
        env.storage()
            .persistent()
            .set(&DataKey::AllowedVault(vault.clone()), &false);
        Self::extend_allowlist_ttl(&env, &DataKey::AllowedVault(vault));
        Ok(())
    }

    pub fn propose_allow_vault(env: Env, vault: BytesN<32>) -> u64 {
        Self::require_admin(&env);
        let mut change = Self::blank_change(5);
        change.vault = Some(vault);
        Self::propose_change(&env, change)
    }

    /// Treasurer rotation is always timelocked: a stolen admin key
    /// cannot instantly install its own treasurer and sign routes.
    /// The new treasurer must prove possession of the new key at
    /// proposal time, signing the network- and router-bound
    /// treasurer-possession message (see scrub_common) with it, so a
    /// rotation to a key nobody controls cannot sit pending. Bad
    /// possession signature traps in the host verifier (CAP-87).
    pub fn propose_treasurer_rotation(
        env: Env,
        new_treasurer_pk: BytesN<1952>,
        possession_sig: BytesN<3309>,
    ) -> u64 {
        Self::require_admin(&env);
        let msg = treasurer_possession_message(&env, &new_treasurer_pk);
        verify_ml_dsa_65(&env, &new_treasurer_pk, &msg, &possession_sig);
        let mut change = Self::blank_change(1);
        change.treasurer_pk = Some(new_treasurer_pk);
        Self::propose_change(&env, change)
    }

    pub fn propose_admin_rotation(env: Env, new_admin: Address) -> u64 {
        Self::require_admin(&env);
        let mut change = Self::blank_change(6);
        change.new_address = Some(new_admin);
        Self::propose_change(&env, change)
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
        Self::extend_ttl(&env);
        let mut cfg = Self::config(&env);
        cfg.admin = pending.clone();
        env.storage().instance().set(&DataKey::Config, &cfg);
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
        let mut change = Self::blank_change(7);
        change.new_address = Some(new_guardian);
        Self::propose_change(&env, change)
    }

    // ---- timelocked recovery (named exception to the gate claim) ----

    /// Admin proposes moving `amount` USDC to `recipient`. Nothing moves
    /// here. The proposal is public and cannot execute until
    /// `recovery_delay_secs` has passed, and execution additionally
    /// requires the treasurer signature, so no single key can drain.
    pub fn propose_recovery(env: Env, recipient: Address, amount: i128) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        if amount <= 0 {
            return Err(ScrubError::InvalidAmount);
        }
        let cfg = Self::config(&env);
        let now = env.ledger().timestamp();
        let proposal_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextRecoveryId)
            .unwrap_or(1);
        let proposal = RecoveryProposal {
            recipient: recipient.clone(),
            amount,
            proposed_at: now,
            execute_after: now + cfg.recovery_delay_secs,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Recovery(proposal_id), &proposal);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Recovery(proposal_id), 100_000, 535_679);
        env.storage()
            .instance()
            .set(&DataKey::NextRecoveryId, &(proposal_id + 1));
        env.events().publish(
            (symbol_short!("recovery"), symbol_short!("proposed")),
            (proposal_id, recipient, amount, proposal.execute_after),
        );
        Ok(proposal_id)
    }

    pub fn get_recovery(env: Env, proposal_id: u64) -> Option<RecoveryProposal> {
        env.storage()
            .persistent()
            .get(&DataKey::Recovery(proposal_id))
    }

    /// Admin cancels a pending recovery. Cancelling is always allowed,
    /// including after the delay, until execution removes the proposal.
    pub fn cancel_recovery(env: Env, proposal_id: u64) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Recovery(proposal_id))
        {
            return Err(ScrubError::RecoveryNotFound);
        }
        env.storage()
            .persistent()
            .remove(&DataKey::Recovery(proposal_id));
        env.events().publish(
            (symbol_short!("recovery"), symbol_short!("cancelled")),
            proposal_id,
        );
        Ok(())
    }

    /// Execute after the timelock. Requires BOTH admin authorization
    /// (multisig account in production) AND the treasurer ML-DSA-65
    /// signature over the exact stored proposal, so neither side alone
    /// can move funds, and never before the public delay has passed.
    pub fn execute_recovery(
        env: Env,
        proposal_id: u64,
        treasurer_sig: BytesN<3309>,
    ) -> Result<(), ScrubError> {
        Self::require_admin(&env);
        let proposal: RecoveryProposal = env
            .storage()
            .persistent()
            .get(&DataKey::Recovery(proposal_id))
            .ok_or(ScrubError::RecoveryNotFound)?;
        if env.ledger().timestamp() < proposal.execute_after {
            env.events().publish(
                (symbol_short!("recovery"), symbol_short!("too_early")),
                proposal_id,
            );
            return Err(ScrubError::RecoveryTooEarly);
        }
        let cfg = Self::config(&env);
        let msg = recovery_message(
            &env,
            proposal_id,
            &proposal.recipient,
            proposal.amount,
            proposal.execute_after,
        );
        // Traps on bad signature (CAP-87), like route authorization.
        verify_ml_dsa_65(&env, &cfg.treasurer_pk, &msg, &treasurer_sig);
        // Remove first so the proposal can never execute twice.
        env.storage()
            .persistent()
            .remove(&DataKey::Recovery(proposal_id));
        let usdc = token::Client::new(&env, &cfg.usdc_sac);
        usdc.transfer(
            &env.current_contract_address(),
            &proposal.recipient,
            &proposal.amount,
        );
        env.events().publish(
            (symbol_short!("recovery"), symbol_short!("executed")),
            (proposal_id, proposal.recipient, proposal.amount),
        );
        Ok(())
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
        // Gate: attestation total cap. The signed cap is a public signal
        // and the circuit proves it no greater than the liabilities the
        // reserves cover, so splitting outflow across many routes cannot
        // exceed what this attestation backs in aggregate.
        if report.max_total_amount <= 0 {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("att_cap")), false);
            return Err(ScrubError::AttestationCapExceeded);
        }

        // Public signals: [commitment, epoch, min_ratio_bps, max_total_amount]
        if public_signals.len() != 4 {
            return Err(ScrubError::InvalidPublicSignals);
        }
        let mut epoch_bytes = [0u8; 32];
        epoch_bytes[24..].copy_from_slice(&report.epoch.to_be_bytes());
        let mut ratio_bytes = [0u8; 32];
        ratio_bytes[28..].copy_from_slice(&report.min_ratio_bps.to_be_bytes());
        let mut cap_bytes = [0u8; 32];
        cap_bytes[16..].copy_from_slice(&report.max_total_amount.to_be_bytes());
        if public_signals.get(0).unwrap() != report.commitment
            || public_signals.get(1).unwrap() != BytesN::from_array(&env, &epoch_bytes)
            || public_signals.get(2).unwrap() != BytesN::from_array(&env, &ratio_bytes)
            || public_signals.get(3).unwrap() != BytesN::from_array(&env, &cap_bytes)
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

        let mut preimage = Bytes::from_slice(&env, b"SCRUB:ATTESTATION:V2:");
        preimage.extend_from_slice(&env.ledger().network_id().to_array());
        preimage.append(&env.current_contract_address().to_string().to_bytes());
        preimage.extend_from_slice(&report.commitment.to_array());
        preimage.extend_from_slice(&report.epoch.to_be_bytes());
        preimage.extend_from_slice(&attestor_id.to_be_bytes());
        preimage.extend_from_slice(&report.max_total_amount.to_be_bytes());
        let attestation_id = env.crypto().sha256(&preimage).to_bytes();
        let attestation = Attestation {
            attestor_id,
            epoch: report.epoch,
            valuation_price: report.valuation_price,
            commitment: report.commitment,
            expires_at: env.ledger().timestamp() + cfg.attestation_ttl_secs,
            max_total_amount: report.max_total_amount,
            min_ratio_bps: report.min_ratio_bps,
            routed_total: 0,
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
        // Policy first: cheap, signature-independent checks reject
        // over-cap / wrong-rail / unallowlisted requests before any
        // attestation lookup or ML-DSA verification.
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
        // Extend allowlist TTLs on read when the entry exists, so an
        // actively used destination/vault cannot archive away. A
        // missing entry stays missing (not allowed); extend_ttl would
        // trap on it.
        let dest_key = DataKey::AllowedDest(req.dest_domain);
        if env.storage().persistent().has(&dest_key) {
            Self::extend_allowlist_ttl(&env, &dest_key);
        }
        let dest_allowed: bool = env.storage().persistent().get(&dest_key).unwrap_or(false);
        if !dest_allowed {
            return Err(ScrubError::DestinationNotAllowed);
        }
        let vault_key = DataKey::AllowedVault(req.vault.clone());
        if env.storage().persistent().has(&vault_key) {
            Self::extend_allowlist_ttl(&env, &vault_key);
        }
        let vault_allowed: bool = env.storage().persistent().get(&vault_key).unwrap_or(false);
        if !vault_allowed {
            return Err(ScrubError::VaultNotAllowed);
        }
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("policy")), true);
        let mut attestation: Attestation = env
            .storage()
            .persistent()
            .get(&DataKey::Attestation(attestation_id.clone()))
            .ok_or(ScrubError::AttestationNotFound)?;
        // A newer epoch revokes every older attestation immediately,
        // however much of its TTL remains: only the latest accepted
        // report can authorize a route.
        if attestation.epoch != Self::last_epoch(env.clone()) {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("revoked")), false);
            return Err(ScrubError::AttestationRevoked);
        }
        if now > attestation.expires_at {
            return Err(ScrubError::AttestationExpired);
        }
        // Aggregate cap: this route plus everything already routed
        // against the attestation must stay inside its proved ceiling.
        if req.amount > attestation.max_total_amount - attestation.routed_total {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("att_cap")), false);
            return Err(ScrubError::AttestationCapExceeded);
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

        // Gate: on-chain reserve check. The reserve account fixed at
        // deploy must still hold, right now, enough of the reserve token
        // to cover max_total_amount x min_ratio, priced by the fresh
        // agreeing USDC/USD peg readings (lower of two). The reserve
        // asset is externally issued Circle USDC, not a token Scrub
        // mints. Both figures are public
        // proof inputs, so liabilities stay private. Reserves moved
        // after attestation therefore block the route. A balance of any
        // other token does not count.
        let mut prices: [i128; 3] = [0; 3];
        let mut price_count = 0usize;
        for reading in quorum_result.peg_readings.iter() {
            if reading.fresh && reading.agrees && reading.price > 0 && price_count < 3 {
                prices[price_count] = reading.price;
                price_count += 1;
            }
        }
        if price_count < 2 {
            return Err(ScrubError::StaleOracle);
        }
        // Median of 2 is the lower reading (conservative for reserves).
        let oracle_price = if price_count == 2 {
            prices[0].min(prices[1])
        } else {
            let mut sorted = prices;
            sorted.sort_unstable();
            sorted[1]
        };
        let reserve_balance =
            token::Client::new(&env, &cfg.reserve_token).balance(&cfg.reserve_account);
        // Required USD value in 7-decimal stroops, rounded up:
        // ceil(max_total_amount * min_ratio_bps / 10000).
        let required = attestation
            .max_total_amount
            .checked_mul(attestation.min_ratio_bps as i128)
            .map(|v| (v + 9_999) / 10_000);
        // Reserve value in USD stroops: balance / 10^decimals tokens at
        // oracle_price (USD x 1e7) each, x 1e7 stroops per USD, i.e.
        // balance * oracle_price / 10^decimals. Split the division so a
        // large balance cannot overflow before the comparison; overflow
        // of the whole-token part means the value dwarfs any requirement.
        let denom = 10i128.pow(cfg.reserve_decimals);
        let reserve_value = (reserve_balance / denom)
            .checked_mul(oracle_price)
            .and_then(|whole| {
                ((reserve_balance % denom) * oracle_price / denom).checked_add(whole)
            });
        let covered = match (required, reserve_value) {
            (Some(req), Some(value)) => reserve_balance > 0 && value >= req,
            (Some(_), None) => reserve_balance > 0,
            _ => false,
        };
        if !covered {
            env.events()
                .publish((symbol_short!("gate"), symbol_short!("reserve")), false);
            return Err(ScrubError::ReserveShortfall);
        }
        env.events()
            .publish((symbol_short!("gate"), symbol_short!("reserve")), true);

        // All gates passed. Consume nonce and attestation cap before
        // calling the rail; a failed burn rolls both back with the tx.
        attestation.routed_total += req.amount;
        env.storage()
            .persistent()
            .set(&DataKey::Attestation(attestation_id.clone()), &attestation);
        env.storage()
            .persistent()
            .set(&DataKey::Nonce(req.nonce), &true);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Nonce(req.nonce), 100_000, 535_679);
        let mut preimage = Bytes::from_slice(&env, b"SCRUB:ROUTE:V2:");
        preimage.extend_from_slice(&env.ledger().network_id().to_array());
        preimage.append(&env.current_contract_address().to_string().to_bytes());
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
