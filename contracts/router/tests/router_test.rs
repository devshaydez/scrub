use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient};
use scrub_common::{AttestorSig, Groth16Proof, Report, ScrubError, VerificationKey};
use scrub_router::{Router, RouterClient, RouterConfig};
use soroban_sdk::{testutils::Address as _, vec, Address, BytesN, Env, Vec};

fn hex_decode(s: &str) -> std::vec::Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn fixture(env: &Env, key: &str) -> soroban_sdk::Bytes {
    let raw = include_str!("router_fixture.json");
    let start = raw.find(&format!("\"{}\": \"", key)).unwrap() + key.len() + 5;
    let end = raw[start..].find('"').unwrap() + start;
    soroban_sdk::Bytes::from_slice(env, &hex_decode(&raw[start..end]))
}
fn pk(env: &Env, key: &str) -> BytesN<1952> {
    let b = fixture(env, key);
    let mut arr = [0u8; 1952];
    b.copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn dummy_vk(env: &Env) -> VerificationKey {
    VerificationKey {
        alpha: BytesN::from_array(env, &[0u8; 64]),
        beta: BytesN::from_array(env, &[0u8; 128]),
        gamma: BytesN::from_array(env, &[0u8; 128]),
        delta: BytesN::from_array(env, &[0u8; 128]),
        ic: vec![
            env,
            BytesN::from_array(env, &[0u8; 64]),
            BytesN::from_array(env, &[0u8; 64]),
            BytesN::from_array(env, &[0u8; 64]),
            BytesN::from_array(env, &[0u8; 64]),
        ],
    }
}

struct Harness<'a> {
    router: RouterClient<'a>,
    registry: AttestorRegistryClient<'a>,
}

fn setup(env: &Env) -> Harness<'_> {
    setup_threshold(env, 1)
}

fn setup_threshold(env: &Env, attestor_threshold: u32) -> Harness<'_> {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let registry_id = env.register(AttestorRegistry, (&admin,));
    let cfg = RouterConfig {
        admin: admin.clone(),
        registry: registry_id.clone(),
        quorum: Address::generate(env),
        treasurer_pk: pk(env, "treasurer_pk"),
        usdc_sac: Address::generate(env),
        cctp_messenger: Address::generate(env),
        vk: dummy_vk(env),
        max_route_amount: 1_000_000_000,
        attestation_ttl_secs: 3600,
        cctp_max_fee: 600_000,
        attestor_threshold,
    };
    let router_id = env.register(Router, (&cfg,));
    Harness {
        router: RouterClient::new(env, &router_id),
        registry: AttestorRegistryClient::new(env, &registry_id),
    }
}

fn report(env: &Env) -> Report {
    Report {
        epoch: 1,
        valuation_price: 10_000_000,
        commitment: BytesN::from_array(env, &[0xab; 32]),
        min_ratio_bps: 10_000,
    }
}
fn sig_key(env: &Env, key: &str) -> BytesN<3309> {
    let b = fixture(env, key);
    let mut arr = [0u8; 3309];
    b.copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn sig(env: &Env) -> BytesN<3309> {
    let b = fixture(env, "report_sig");
    let mut arr = [0u8; 3309];
    b.copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn signers(env: &Env, count: u32) -> Vec<AttestorSig> {
    let mut v = vec![env];
    for _ in 0..count {
        v.push_back(AttestorSig {
            attestor_id: 1,
            public_key: pk(env, "attestor_pk"),
            signature: sig(env),
        });
    }
    v
}
fn dummy_proof(env: &Env) -> Groth16Proof {
    Groth16Proof {
        a: BytesN::from_array(env, &[0u8; 64]),
        b: BytesN::from_array(env, &[0u8; 128]),
        c: BytesN::from_array(env, &[0u8; 64]),
    }
}
fn signals(env: &Env, commitment: [u8; 32]) -> Vec<BytesN<32>> {
    let mut epoch = [0u8; 32];
    epoch[31] = 1;
    let mut ratio = [0u8; 32];
    ratio[30] = 0x27;
    ratio[31] = 0x10; // 10000
    vec![
        env,
        BytesN::from_array(env, &commitment),
        BytesN::from_array(env, &epoch),
        BytesN::from_array(env, &ratio),
    ]
}

#[test]
fn inactive_attestor_rejected() {
    let env = Env::default();
    let h = setup(&env);
    let res = h.router.try_submit_attestation(
        &signers(&env, 1),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xab; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::AttestorInactive)));
}

#[test]
fn commitment_mismatch_rejected_after_valid_signature() {
    let env = Env::default();
    let h = setup(&env);
    h.registry.add_attestor(
        &1,
        &pk(&env, "attestor_pk"),
        &sig_key(&env, "possession_sig"),
    );
    // Valid ML-DSA report signature, but proof public signal commitment differs.
    let res = h.router.try_submit_attestation(
        &signers(&env, 1),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xcd; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::CommitmentMismatch)));
}

#[test]
fn bad_proof_rejected_after_valid_signature_and_commitment() {
    let env = Env::default();
    let h = setup(&env);
    h.registry.add_attestor(
        &1,
        &pk(&env, "attestor_pk"),
        &sig_key(&env, "possession_sig"),
    );
    let res = h.router.try_submit_attestation(
        &signers(&env, 1),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xab; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::BadProof)));
}

#[test]
fn paused_router_rejects_attestation() {
    let env = Env::default();
    let h = setup(&env);
    h.registry.add_attestor(
        &1,
        &pk(&env, "attestor_pk"),
        &sig_key(&env, "possession_sig"),
    );
    h.router.pause();
    assert!(h.router.paused());
    let res = h.router.try_submit_attestation(
        &signers(&env, 1),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xab; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::Paused)));
    h.router.unpause();
    assert!(!h.router.paused());
}

#[test]
fn threshold_not_met_with_single_signer() {
    let env = Env::default();
    let h = setup_threshold(&env, 2);
    h.registry.add_attestor(
        &1,
        &pk(&env, "attestor_pk"),
        &sig_key(&env, "possession_sig"),
    );
    let res = h.router.try_submit_attestation(
        &signers(&env, 1),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xab; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::ThresholdNotMet)));
}

#[test]
fn duplicate_signer_rejected() {
    let env = Env::default();
    let h = setup_threshold(&env, 2);
    h.registry.add_attestor(
        &1,
        &pk(&env, "attestor_pk"),
        &sig_key(&env, "possession_sig"),
    );
    let res = h.router.try_submit_attestation(
        &signers(&env, 2),
        &report(&env),
        &dummy_proof(&env),
        &signals(&env, [0xab; 32]),
    );
    assert_eq!(res, Err(Ok(ScrubError::DuplicateSigner)));
}
