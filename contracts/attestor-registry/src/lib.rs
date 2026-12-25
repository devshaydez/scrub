#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Attestor registry: holds allowed attestor ML-DSA-65 public keys with
//! rotation and deactivation. Gate 3a (attestor authorization) starts here.
//!
//! The initial attestor set is fixed in the constructor. Adding an
//! attestor or rotating a key afterwards is a loosening change: the
//! admin proposes it, a public timelock delay must pass, and a separate
//! guardian key can veto it meanwhile. Deactivation (tightening) stays
//! instant. A stolen admin key therefore cannot instantly install its
//! own attestor and sign reports.
use scrub_common::{verify_ml_dsa_65, ScrubError};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Bytes, BytesN, Env, Vec,
};

#[derive(Clone)]
#[contracttype]
pub struct Attestor {
    pub public_key: BytesN<1952>,
    pub active: bool,
    pub version: u32,
}

#[derive(Clone)]
#[contracttype]
pub struct InitialAttestor {
    pub attestor_id: u32,
    pub public_key: BytesN<1952>,
    pub possession_sig: BytesN<3309>,
}

/// Pending loosening change. kind: 1 add attestor, 2 rotate key,
/// 3 admin rotation, 4 guardian rotation.
#[derive(Clone)]
#[contracttype]
pub struct AdminChange {
    pub kind: u32,
    pub attestor_id: u32,
    pub public_key: Option<BytesN<1952>>,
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
    Attestor(u32),
    NextAdminChangeId,
    AdminChange(u64),
}

#[contract]
pub struct AttestorRegistry;

#[contractimpl]
impl AttestorRegistry {
    pub fn __constructor(
        env: Env,
        admin: Address,
        guardian: Address,
        admin_delay_secs: u64,
        initial: Vec<InitialAttestor>,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Guardian, &guardian);
        env.storage()
            .instance()
            .set(&DataKey::AdminDelay, &admin_delay_secs);
        env.storage()
            .instance()
            .set(&DataKey::NextAdminChangeId, &1u64);
        for i in 0..initial.len() {
            let a = initial.get(i).unwrap();
            // A repeated id must not silently overwrite the earlier key.
            if env
                .storage()
                .persistent()
                .has(&DataKey::Attestor(a.attestor_id))
            {
                panic!("duplicate attestor_id in constructor");
            }
            Self::verify_possession(&env, a.attestor_id, &a.public_key, &a.possession_sig);
            env.storage().persistent().set(
                &DataKey::Attestor(a.attestor_id),
                &Attestor {
                    public_key: a.public_key,
                    active: true,
                    version: 1,
                },
            );
            env.storage().persistent().extend_ttl(
                &DataKey::Attestor(a.attestor_id),
                100_000,
                535_679,
            );
        }
    }

    fn verify_possession(
        env: &Env,
        attestor_id: u32,
        public_key: &BytesN<1952>,
        possession_sig: &BytesN<3309>,
    ) {
        // Proof of key possession: attestor signs
        // "SCRUB:ATTESTOR:REGISTER:V1" || attestor_id u32BE || public_key.
        // One operator could still hold several IDs; that remains an
        // off-chain trust assumption, documented in README/ARCHITECTURE.
        let mut msg = Bytes::from_slice(env, b"SCRUB:ATTESTOR:REGISTER:V1");
        msg.extend_from_slice(&attestor_id.to_be_bytes());
        msg.extend_from_slice(&public_key.to_array());
        verify_ml_dsa_65(env, public_key, &msg, possession_sig);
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
            attestor_id: 0,
            public_key: None,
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
        // Re-check attestor existence at execution time, before removing
        // the proposal, so a conflicting change stays pending for veto or
        // cancellation instead of overwriting a registered attestor.
        match change.kind {
            1 if env
                .storage()
                .persistent()
                .has(&DataKey::Attestor(change.attestor_id)) =>
            {
                return Err(ScrubError::AttestorExists)
            }
            2 if !env
                .storage()
                .persistent()
                .has(&DataKey::Attestor(change.attestor_id)) =>
            {
                return Err(ScrubError::AttestorInactive)
            }
            _ => {}
        }
        env.storage().persistent().remove(&DataKey::AdminChange(id));
        match change.kind {
            1 => {
                env.storage().persistent().set(
                    &DataKey::Attestor(change.attestor_id),
                    &Attestor {
                        public_key: change.public_key.unwrap(),
                        active: true,
                        version: 1,
                    },
                );
                env.storage().persistent().extend_ttl(
                    &DataKey::Attestor(change.attestor_id),
                    100_000,
                    535_679,
                );
            }
            2 => {
                let mut attestor: Attestor = env
                    .storage()
                    .persistent()
                    .get(&DataKey::Attestor(change.attestor_id))
                    .ok_or(ScrubError::AttestorInactive)?;
                attestor.public_key = change.public_key.unwrap();
                attestor.version += 1;
                env.storage()
                    .persistent()
                    .set(&DataKey::Attestor(change.attestor_id), &attestor);
                env.storage().persistent().extend_ttl(
                    &DataKey::Attestor(change.attestor_id),
                    100_000,
                    535_679,
                );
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
        env.events().publish(
            (symbol_short!("adminchg"), symbol_short!("executed")),
            (id, change.kind),
        );
        Ok(())
    }

    /// Adding an attestor after deploy is timelocked. Possession is
    /// verified at proposal time so a bad key cannot sit pending.
    pub fn propose_add_attestor(
        env: Env,
        attestor_id: u32,
        public_key: BytesN<1952>,
        possession_sig: BytesN<3309>,
    ) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        // Adding must never overwrite a registered attestor (active or
        // deactivated); key changes go through propose_rotate_key.
        if env
            .storage()
            .persistent()
            .has(&DataKey::Attestor(attestor_id))
        {
            return Err(ScrubError::AttestorExists);
        }
        Self::verify_possession(&env, attestor_id, &public_key, &possession_sig);
        let mut change = Self::blank(1);
        change.attestor_id = attestor_id;
        change.public_key = Some(public_key);
        Ok(Self::propose(&env, change))
    }

    /// Key rotation is timelocked and needs possession of the new key.
    pub fn propose_rotate_key(
        env: Env,
        attestor_id: u32,
        new_public_key: BytesN<1952>,
        possession_sig: BytesN<3309>,
    ) -> Result<u64, ScrubError> {
        Self::require_admin(&env);
        // Unknown id: AttestorInactive (#1, "not registered or not
        // active") is the existing code for this; no separate
        // AttestorNotFound code is introduced. A deactivated attestor
        // may still rotate; rotation does not reactivate it.
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Attestor(attestor_id))
        {
            return Err(ScrubError::AttestorInactive);
        }
        Self::verify_possession(&env, attestor_id, &new_public_key, &possession_sig);
        let mut change = Self::blank(2);
        change.attestor_id = attestor_id;
        change.public_key = Some(new_public_key);
        Ok(Self::propose(&env, change))
    }

    pub fn propose_admin_rotation(env: Env, new_admin: Address) -> u64 {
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

    /// Deactivation is tightening: instant.
    pub fn deactivate(env: Env, attestor_id: u32) {
        Self::require_admin(&env);
        let mut attestor: Attestor = env
            .storage()
            .persistent()
            .get(&DataKey::Attestor(attestor_id))
            .expect("unknown attestor");
        attestor.active = false;
        env.storage()
            .persistent()
            .set(&DataKey::Attestor(attestor_id), &attestor);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Attestor(attestor_id), 100_000, 535_679);
        env.events().publish(
            (symbol_short!("attestor"), symbol_short!("inactive")),
            attestor_id,
        );
    }

    pub fn is_active(env: Env, attestor_id: u32, public_key: BytesN<1952>) -> bool {
        match env
            .storage()
            .persistent()
            .get::<_, Attestor>(&DataKey::Attestor(attestor_id))
        {
            Some(a) => a.active && a.public_key == public_key,
            None => false,
        }
    }

    pub fn get_attestor(env: Env, attestor_id: u32) -> Option<Attestor> {
        env.storage()
            .persistent()
            .get(&DataKey::Attestor(attestor_id))
    }
}
