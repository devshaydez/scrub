#![no_std]
//! Toolchain spike: prove ML-DSA-65 native verify and BN254 Groth16 verify
//! compile, unit-test and deploy on Stellar testnet (Protocol 30).
use soroban_sdk::{
    contract, contractimpl,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Bytes, BytesN, Env, Vec,
};

#[contract]
pub struct Spike;

#[contractimpl]
impl Spike {
    /// Verify an ML-DSA-65 signature. Traps (host panic) on invalid signature,
    /// per CAP-87: there is no error-code return path for a bad signature.
    pub fn verify_ml_dsa_65(
        env: Env,
        public_key: BytesN<1952>,
        message: Bytes,
        signature: BytesN<3309>,
    ) -> bool {
        let ctx = Bytes::new(&env);
        env.crypto()
            .ml_dsa_65_verify(&public_key, &message, &signature, &ctx);
        true
    }

    /// BN254 pairing sanity: e(G1, G2) check via pairing_check with negated
    /// first point must return true for e(-P,Q)*e(P,Q)==1 style identity.
    /// Full Groth16 verify lives in the router; this proves host functions link.
    pub fn bn254_pairing_identity(env: Env, g1: BytesN<64>, g2: BytesN<128>) -> bool {
        let bn = env.crypto().bn254();
        let p = Bn254G1Affine::from_array(&env, &g1.to_array());
        let q = Bn254G2Affine::from_array(&env, &g2.to_array());
        let neg_p = -p.clone();
        let vp1: Vec<Bn254G1Affine> = vec![&env, neg_p, p];
        let vp2: Vec<Bn254G2Affine> = vec![&env, q.clone(), q];
        bn.pairing_check(vp1, vp2)
    }

    pub fn bn254_g1_mul(env: Env, g1: BytesN<64>, scalar: BytesN<32>) -> BytesN<64> {
        let bn = env.crypto().bn254();
        let p = Bn254G1Affine::from_array(&env, &g1.to_array());
        let s = Bn254Fr::from_bytes(scalar);
        let r = bn.g1_mul(&p, &s);
        BytesN::from_array(&env, &r.to_array())
    }
}
