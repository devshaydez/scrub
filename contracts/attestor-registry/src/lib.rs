#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! Attestor registry: holds allowed attestor ML-DSA-65 public keys with
//! rotation and deactivation. Gate 3a (attestor authorization) starts here.
use scrub_common::verify_ml_dsa_65;
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Bytes, BytesN, Env,
};

#[derive(Clone)]
#[contracttype]
pub struct Attestor {
    pub public_key: BytesN<1952>,
    pub active: bool,
    pub version: u32,
}

#[contracttype]
enum DataKey {
    Admin,
    Attestor(u32),
}

#[contract]
pub struct AttestorRegistry;

#[contractimpl]
impl AttestorRegistry {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    fn require_admin(env: &Env) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
    }

    pub fn add_attestor(
        env: Env,
        attestor_id: u32,
        public_key: BytesN<1952>,
        possession_sig: BytesN<3309>,
    ) {
        Self::require_admin(&env);
        // Proof of key possession: attestor signs
        // "SCRUB:ATTESTOR:REGISTER:V1" || attestor_id u32BE || public_key.
        // One operator could still hold several IDs; that remains an
        // off-chain trust assumption, documented in README/ARCHITECTURE.
        let mut msg = Bytes::from_slice(&env, b"SCRUB:ATTESTOR:REGISTER:V1");
        msg.extend_from_slice(&attestor_id.to_be_bytes());
        msg.extend_from_slice(&public_key.to_array());
        verify_ml_dsa_65(&env, &public_key, &msg, &possession_sig);
        env.storage().instance().extend_ttl(100_000, 535_679);
        let attestor = Attestor {
            public_key,
            active: true,
            version: 1,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Attestor(attestor_id), &attestor);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Attestor(attestor_id), 100_000, 535_679);
        env.events().publish(
            (symbol_short!("attestor"), symbol_short!("added")),
            attestor_id,
        );
    }

    /// Key rotation: replace the key, bump version, keep active flag.
    pub fn rotate_key(env: Env, attestor_id: u32, new_public_key: BytesN<1952>) {
        Self::require_admin(&env);
        let mut attestor: Attestor = env
            .storage()
            .persistent()
            .get(&DataKey::Attestor(attestor_id))
            .expect("unknown attestor");
        attestor.public_key = new_public_key;
        attestor.version += 1;
        env.storage()
            .persistent()
            .set(&DataKey::Attestor(attestor_id), &attestor);
        env.events().publish(
            (symbol_short!("attestor"), symbol_short!("rotated")),
            (attestor_id, attestor.version),
        );
    }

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
