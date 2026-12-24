use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient};
use scrub_common::{AttestorSig, Groth16Proof, Report, ScrubError, VerificationKey};
use scrub_router::{Router, RouterClient, RouterConfig};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    vec, Address, BytesN, Env, Vec,
};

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

fn bytes_n<const N: usize>(env: &Env, key: &str) -> BytesN<N> {
    let b = fixture(env, key);
    let mut arr = [0u8; N];
    b.copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn real_vk(env: &Env) -> VerificationKey {
    VerificationKey {
        alpha: bytes_n(env, "vk_alpha"),
        beta: bytes_n(env, "vk_beta"),
        gamma: bytes_n(env, "vk_gamma"),
        delta: bytes_n(env, "vk_delta"),
        ic: vec![
            env,
            bytes_n(env, "vk_ic0"),
            bytes_n(env, "vk_ic1"),
            bytes_n(env, "vk_ic2"),
            bytes_n(env, "vk_ic3"),
        ],
    }
}
fn real_proof(env: &Env, epoch: u64) -> Groth16Proof {
    Groth16Proof {
        a: bytes_n(env, &format!("proof_epoch{epoch}_a")),
        b: bytes_n(env, &format!("proof_epoch{epoch}_b")),
        c: bytes_n(env, &format!("proof_epoch{epoch}_c")),
    }
}
fn setup_real_vk(env: &Env) -> Harness<'_> {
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
        vk: real_vk(env),
        max_route_amount: 1_000_000_000,
        attestation_ttl_secs: 3600,
        cctp_max_fee: 600_000,
        attestor_threshold: 1,
    };
    let router_id = env.register(Router, (&cfg,));
    let h = Harness {
        router: RouterClient::new(env, &router_id),
        registry: AttestorRegistryClient::new(env, &registry_id),
    };
    h.registry
        .add_attestor(&1, &pk(env, "attestor_pk"), &sig_key(env, "possession_sig"));
    h
}
fn report_for(env: &Env, epoch: u64, commitment_key: &str, min_ratio_bps: u32) -> Report {
    Report {
        epoch,
        valuation_price: 10_000_000,
        commitment: bytes_n(env, commitment_key),
        min_ratio_bps,
    }
}
fn signers_with(env: &Env, sig_key_name: &str) -> Vec<AttestorSig> {
    vec![
        env,
        AttestorSig {
            attestor_id: 1,
            public_key: pk(env, "attestor_pk"),
            signature: sig_key(env, sig_key_name),
        },
    ]
}
fn signals_for(env: &Env, commitment_key: &str, epoch: u64, min_ratio_bps: u32) -> Vec<BytesN<32>> {
    let mut epoch_bytes = [0u8; 32];
    epoch_bytes[24..].copy_from_slice(&epoch.to_be_bytes());
    let mut ratio_bytes = [0u8; 32];
    ratio_bytes[28..].copy_from_slice(&min_ratio_bps.to_be_bytes());
    vec![
        env,
        bytes_n(env, commitment_key),
        BytesN::from_array(env, &epoch_bytes),
        BytesN::from_array(env, &ratio_bytes),
    ]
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

#[test]
fn ratio_10000_attestation_succeeds_and_sets_last_epoch() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    assert_eq!(h.router.last_epoch(), 0);
    let id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    assert_eq!(h.router.last_epoch(), 5);
    let stored = h.router.get_attestation(&id).unwrap();
    assert_eq!(stored.epoch, 5);
}

#[test]
fn replay_same_attestation_after_expiry_and_older_epoch_rejected() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    // Advance ledger time past the 3600s attestation TTL: the stored
    // attestation is expired, and resubmitting the identical signed
    // report and proof must not refresh it.
    env.ledger().with_mut(|li| li.timestamp += 7200);
    let replay = h.router.try_submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    assert_eq!(replay, Err(Ok(ScrubError::EpochReplay)));
    // An older epoch is rejected the same way.
    let older = h.router.try_submit_attestation(
        &signers_with(&env, "sig_epoch4_ratio10000"),
        &report_for(&env, 4, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 4, 10_000),
    );
    assert_eq!(older, Err(Ok(ScrubError::EpochReplay)));
    assert_eq!(h.router.last_epoch(), 5);
}

#[test]
fn epoch_zero_rejected_on_fresh_router() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    let res = h.router.try_submit_attestation(
        &signers_with(&env, "sig_epoch0_ratio10000"),
        &report_for(&env, 0, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 0, 10_000),
    );
    assert_eq!(res, Err(Ok(ScrubError::EpochReplay)));
    assert_eq!(h.router.last_epoch(), 0);
}

#[test]
fn reserve_ratio_below_floor_rejected_before_proof() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    // Dummy proof on purpose: the ratio floor must fire before proof
    // verification, so the error is ReserveRatioTooLow, not BadProof.
    for (sig, ratio) in [("sig_epoch7_ratio9999", 9_999u32), ("sig_epoch7_ratio0", 0)] {
        let res = h.router.try_submit_attestation(
            &signers_with(&env, sig),
            &report_for(&env, 7, "commitment_epoch6", ratio),
            &dummy_proof(&env),
            &signals_for(&env, "commitment_epoch6", 7, ratio),
        );
        assert_eq!(res, Err(Ok(ScrubError::ReserveRatioTooLow)));
    }
    // Blocked attempts do not consume the epoch.
    assert_eq!(h.router.last_epoch(), 0);
}

#[test]
fn failed_attestation_does_not_consume_epoch() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    let bad = h.router.try_submit_attestation(
        &signers_with(&env, "sig_epoch6_ratio10000"),
        &report_for(&env, 6, "commitment_epoch6", 10_000),
        &dummy_proof(&env),
        &signals_for(&env, "commitment_epoch6", 6, 10_000),
    );
    assert_eq!(bad, Err(Ok(ScrubError::BadProof)));
    assert_eq!(h.router.last_epoch(), 0);
    // Same epoch with the real proof now succeeds.
    h.router.submit_attestation(
        &signers_with(&env, "sig_epoch6_ratio10000"),
        &report_for(&env, 6, "commitment_epoch6", 10_000),
        &real_proof(&env, 6),
        &signals_for(&env, "commitment_epoch6", 6, 10_000),
    );
    assert_eq!(h.router.last_epoch(), 6);
}
