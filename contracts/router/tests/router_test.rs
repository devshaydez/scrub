use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient, InitialAttestor};
use scrub_common::{
    AttestorSig, Groth16Proof, OracleReading, QuorumResult, Report, RouteRequest, ScrubError,
    VerificationKey,
};
use scrub_router::{Router, RouterClient, RouterConfig};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger as _},
    token, vec, Address, Bytes, BytesN, Env, Vec,
};

// Mock quorum that always passes, and mock CCTP messenger that accepts
// the burn call without moving funds, for the successful-route test.
#[contract]
pub struct MockQuorum;
#[contractimpl]
impl MockQuorum {
    pub fn read_quorum(env: Env, _valuation_price: i128) -> (QuorumResult, u32) {
        (
            QuorumResult {
                agree_count: 3,
                fresh_count: 3,
                readings: vec![
                    &env,
                    OracleReading {
                        source: symbol_short!("mock"),
                        price: 10_000_000,
                        timestamp: env.ledger().timestamp(),
                        fresh: true,
                        agrees: true,
                    },
                    OracleReading {
                        source: symbol_short!("mock2"),
                        price: 10_000_000,
                        timestamp: env.ledger().timestamp(),
                        fresh: true,
                        agrees: true,
                    },
                ],
                peg_agree_count: 2,
                peg_readings: vec![
                    &env,
                    OracleReading {
                        source: symbol_short!("mock"),
                        price: 10_000_000,
                        timestamp: env.ledger().timestamp(),
                        fresh: true,
                        agrees: true,
                    },
                    OracleReading {
                        source: symbol_short!("mock2"),
                        price: 10_000_000,
                        timestamp: env.ledger().timestamp(),
                        fresh: true,
                        agrees: true,
                    },
                ],
            },
            0,
        )
    }
}

#[contract]
pub struct MockStaleQuorum;
#[contractimpl]
impl MockStaleQuorum {
    pub fn read_quorum(env: Env, _valuation_price: i128) -> (QuorumResult, u32) {
        (
            QuorumResult {
                agree_count: 0,
                fresh_count: 0,
                readings: vec![
                    &env,
                    OracleReading {
                        source: symbol_short!("mock"),
                        price: 10_000_000,
                        timestamp: 0,
                        fresh: false,
                        agrees: false,
                    },
                ],
                peg_agree_count: 2,
                peg_readings: vec![&env],
            },
            1,
        )
    }
}

#[contract]
pub struct MockCctp;
#[contractimpl]
impl MockCctp {
    #[allow(clippy::too_many_arguments)]
    pub fn deposit_for_burn_with_hook(
        _env: Env,
        _caller: Address,
        _amount: i128,
        _destination_domain: u32,
        _mint_recipient: BytesN<32>,
        _burn_token: Address,
        _destination_caller: BytesN<32>,
        _max_fee: i128,
        _min_finality_threshold: u32,
        _hook_data: Bytes,
    ) {
    }
}

/// Fixed router address fixture signatures bind to (see
/// scripts/gen-router-fixture.mjs), on the Stellar testnet network id
/// (SHA-256 of the testnet passphrase).
const TEST_ROUTER: &str = "CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK";
const TESTNET_NETWORK_ID: [u8; 32] = [
    206, 224, 48, 45, 89, 132, 77, 50, 189, 202, 145, 92, 130, 3, 221, 68, 179, 63, 187, 126, 220,
    25, 5, 30, 163, 122, 190, 223, 40, 236, 212, 114,
];
fn register_router(env: &Env, cfg: &RouterConfig) -> Address {
    env.ledger().set_network_id(TESTNET_NETWORK_ID);
    env.register_at(&Address::from_str(env, TEST_ROUTER), Router, (cfg,))
}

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
            bytes_n(env, "vk_ic4"),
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
    setup_real_vk_quorum(env, false)
}
fn setup_real_vk_quorum(env: &Env, stale_quorum: bool) -> Harness<'_> {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let guardian = Address::generate(env);
    let initial = vec![
        env,
        InitialAttestor {
            attestor_id: 1,
            public_key: pk(env, "attestor_pk"),
            possession_sig: sig_key(env, "possession_sig"),
        },
    ];
    let registry_id = env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
    let cfg = RouterConfig {
        admin: admin.clone(),
        registry: registry_id.clone(),
        quorum: if stale_quorum {
            env.register(MockStaleQuorum, ())
        } else {
            env.register(MockQuorum, ())
        },
        treasurer_pk: pk(env, "treasurer_pk"),
        usdc_sac: env
            .register_stellar_asset_contract_v2(admin.clone())
            .address(),
        cctp_messenger: env.register(MockCctp, ()),
        vk: real_vk(env),
        max_route_amount: 1_000_000_000,
        attestation_ttl_secs: 3600,
        cctp_max_fee: 600_000,
        attestor_threshold: 1,
        recovery_delay_secs: 172_800,
        guardian: Address::generate(env),
        admin_delay_secs: 172_800,
        initial_dest_domain: 6,
        initial_vault: BytesN::from_array(env, &[0u8; 32]),
        reserve_token: env
            .register_stellar_asset_contract_v2(admin.clone())
            .address(),
        reserve_account: admin.clone(),
        reserve_decimals: 7,
    };
    let usdc_id = cfg.usdc_sac.clone();
    let reserve_id = cfg.reserve_token.clone();
    let reserve_account = cfg.reserve_account.clone();
    let router_id = register_router(env, &cfg);
    // Fund reserves: 10 test tokens at the mock $1 oracle price cover the
    // epoch-5/6 caps (1-2 USDC at 100% ratio) many times over.
    token::StellarAssetClient::new(env, &reserve_id).mint(&reserve_account, &100_000_000);
    Harness {
        router: RouterClient::new(env, &router_id),
        registry: AttestorRegistryClient::new(env, &registry_id),
        router_id: router_id.clone(),
        usdc_id,
        reserve_id,
        reserve_account,
    }
}
fn cap_for(epoch: u64) -> i128 {
    match epoch {
        6 => 20_000_000,
        _ => 10_000_000,
    }
}
fn report_for(env: &Env, epoch: u64, commitment_key: &str, min_ratio_bps: u32) -> Report {
    Report {
        epoch,
        valuation_price: 10_000_000,
        commitment: bytes_n(env, commitment_key),
        min_ratio_bps,
        max_total_amount: cap_for(epoch),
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
    let mut cap_bytes = [0u8; 32];
    cap_bytes[16..].copy_from_slice(&cap_for(epoch).to_be_bytes());
    vec![
        env,
        bytes_n(env, commitment_key),
        BytesN::from_array(env, &epoch_bytes),
        BytesN::from_array(env, &ratio_bytes),
        BytesN::from_array(env, &cap_bytes),
    ]
}

struct Harness<'a> {
    router: RouterClient<'a>,
    registry: AttestorRegistryClient<'a>,
    router_id: Address,
    usdc_id: Address,
    reserve_id: Address,
    reserve_account: Address,
}

fn setup(env: &Env) -> Harness<'_> {
    setup_threshold(env, 1)
}

fn setup_threshold(env: &Env, attestor_threshold: u32) -> Harness<'_> {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let guardian = Address::generate(env);
    let initial: Vec<InitialAttestor> = vec![env];
    let registry_id = env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
    let cfg = RouterConfig {
        admin: admin.clone(),
        registry: registry_id.clone(),
        quorum: Address::generate(env),
        treasurer_pk: pk(env, "treasurer_pk"),
        usdc_sac: env
            .register_stellar_asset_contract_v2(admin.clone())
            .address(),
        cctp_messenger: Address::generate(env),
        vk: dummy_vk(env),
        max_route_amount: 1_000_000_000,
        attestation_ttl_secs: 3600,
        cctp_max_fee: 600_000,
        attestor_threshold,
        recovery_delay_secs: 172_800,
        guardian: Address::generate(env),
        admin_delay_secs: 172_800,
        initial_dest_domain: 6,
        initial_vault: BytesN::from_array(env, &[0u8; 32]),
        reserve_token: env
            .register_stellar_asset_contract_v2(admin.clone())
            .address(),
        reserve_account: admin.clone(),
        reserve_decimals: 7,
    };
    let usdc_id = cfg.usdc_sac.clone();
    let reserve_id = cfg.reserve_token.clone();
    let reserve_account = cfg.reserve_account.clone();
    let router_id = register_router(env, &cfg);
    Harness {
        router: RouterClient::new(env, &router_id),
        registry: AttestorRegistryClient::new(env, &registry_id),
        router_id: router_id.clone(),
        usdc_id,
        reserve_id,
        reserve_account,
    }
}

fn add_attestor_now(env: &Env, h: &Harness) {
    // Post-deploy attestor adds are timelocked proposals.
    let id = h.registry.propose_add_attestor(
        &1,
        &pk(env, "attestor_pk"),
        &sig_key(env, "possession_sig"),
    );
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    h.registry.execute_admin_change(&id);
}

fn report(env: &Env) -> Report {
    Report {
        epoch: 1,
        valuation_price: 10_000_000,
        commitment: BytesN::from_array(env, &[0xab; 32]),
        min_ratio_bps: 10_000,
        max_total_amount: 10_000_000,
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
    let mut cap = [0u8; 32];
    cap[16..].copy_from_slice(&10_000_000i128.to_be_bytes());
    vec![
        env,
        BytesN::from_array(env, &commitment),
        BytesN::from_array(env, &epoch),
        BytesN::from_array(env, &ratio),
        BytesN::from_array(env, &cap),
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
    add_attestor_now(&env, &h);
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
    add_attestor_now(&env, &h);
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
    add_attestor_now(&env, &h);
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
    add_attestor_now(&env, &h);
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
    add_attestor_now(&env, &h);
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

fn recovery_recipient(env: &Env) -> Address {
    Address::from_str(
        env,
        "CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ",
    )
}

#[test]
fn recovery_too_early_then_executes_after_delay_with_treasurer_sig() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let recipient = recovery_recipient(&env);
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &10_000_000);
    // Recipient needs a USDC trustline (SAC requirement), as on testnet.
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&recipient, &1);
    let id = h.router.propose_recovery(&recipient, &5_000_000);
    assert_eq!(id, 1);
    let proposal = h.router.get_recovery(&id).unwrap();
    assert_eq!(proposal.execute_after, 1_700_172_800);
    // Instant drain is impossible even with the treasurer signature.
    let early = h
        .router
        .try_execute_recovery(&id, &sig_key(&env, "recovery_sig"));
    assert_eq!(early, Err(Ok(ScrubError::RecoveryTooEarly)));
    assert_eq!(token::Client::new(&env, &h.usdc_id).balance(&recipient), 1);
    // After the public delay, admin auth + treasurer sig executes once.
    env.ledger().with_mut(|li| li.timestamp = 1_700_172_800);
    h.router
        .execute_recovery(&id, &sig_key(&env, "recovery_sig"));
    assert_eq!(
        token::Client::new(&env, &h.usdc_id).balance(&recipient),
        5_000_001
    );
    assert_eq!(
        token::Client::new(&env, &h.usdc_id).balance(&h.router_id),
        5_000_000
    );
    assert!(h.router.get_recovery(&id).is_none());
    let again = h
        .router
        .try_execute_recovery(&id, &sig_key(&env, "recovery_sig"));
    assert_eq!(again, Err(Ok(ScrubError::RecoveryNotFound)));
}

#[test]
fn recovery_cancel_and_invalid_amount_and_unknown_id() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let recipient = recovery_recipient(&env);
    assert_eq!(
        h.router.try_propose_recovery(&recipient, &0),
        Err(Ok(ScrubError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_propose_recovery(&recipient, &-1),
        Err(Ok(ScrubError::InvalidAmount))
    );
    let id = h.router.propose_recovery(&recipient, &1_000_000);
    h.router.cancel_recovery(&id);
    assert!(h.router.get_recovery(&id).is_none());
    assert_eq!(
        h.router.try_cancel_recovery(&id),
        Err(Ok(ScrubError::RecoveryNotFound))
    );
    assert_eq!(
        h.router
            .try_execute_recovery(&999, &sig_key(&env, "recovery_sig")),
        Err(Ok(ScrubError::RecoveryNotFound))
    );
}

// Deterministic property/fuzz-style sweep: for many pseudo-random
// amounts and elapsed times, a recovery must never execute before its
// delay, and proposal IDs must strictly increase. Seeded xorshift so CI
// is reproducible; failures print the seed state via the assert values.
#[test]
fn property_recovery_never_executes_before_delay() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let recipient = recovery_recipient(&env);
    let mut state: u64 = 0x9e3779b97f4a7c15;
    let mut next = move || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    let mut last_id = 0u64;
    for _ in 0..64 {
        let amount = (next() % 1_000_000_000) as i128 + 1;
        let elapsed = next() % 172_800; // always strictly before delay
        let id = h.router.propose_recovery(&recipient, &amount);
        assert!(id > last_id);
        last_id = id;
        env.ledger()
            .with_mut(|li| li.timestamp = 1_700_000_000 + elapsed);
        let res = h
            .router
            .try_execute_recovery(&id, &sig_key(&env, "recovery_sig"));
        assert_eq!(res, Err(Ok(ScrubError::RecoveryTooEarly)));
        h.router.cancel_recovery(&id);
        env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    }
}

#[test]
#[should_panic]
fn recovery_wrong_treasurer_signature_traps_after_delay() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let recipient = recovery_recipient(&env);
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &10_000_000);
    let id = h.router.propose_recovery(&recipient, &5_000_000);
    env.ledger().with_mut(|li| li.timestamp = 1_700_172_800);
    // report_sig is a valid ML-DSA signature over a different message:
    // admin authorization alone must not execute recovery.
    h.router.execute_recovery(&id, &sig_key(&env, "report_sig"));
}

#[test]
#[should_panic]
fn recovery_propose_without_admin_auth_traps() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    env.set_auths(&[]);
    h.router
        .propose_recovery(&recovery_recipient(&env), &1_000_000);
}

#[test]
fn admin_hole_attack_rotate_propose_wait_execute_fails_after_guardian_veto() {
    // The review attack: stolen admin rotates treasurer to its own key,
    // proposes, waits out the delay, executes, then signs routes.
    // Guardian veto during the delay kills it permanently.
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    // Attacker key with a valid proof-of-possession signature: the
    // timelock + guardian veto, not possession, is what stops this.
    let attacker_pk = pk(&env, "attacker_pk");
    let id = h
        .router
        .propose_treasurer_rotation(&attacker_pk, &sig_key(&env, "attacker_possession_sig"));
    // Too early even without a veto.
    assert_eq!(
        h.router.try_execute_admin_change(&id),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    // Guardian vetoes; admin cannot override.
    h.router.veto_admin_change(&id);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    assert_eq!(
        h.router.try_execute_admin_change(&id),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    // Cap raise above baseline and new vault are not instant either.
    assert_eq!(
        h.router.try_set_max_route_amount(&2_000_000_000),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    assert_eq!(
        h.router
            .try_allow_vault(&BytesN::from_array(&env, &[7u8; 32]), &true),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    assert_eq!(
        h.router.try_allow_destination(&9, &true),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    // Tightening stays instant.
    h.router.set_max_route_amount(&500_000_000);
    h.router.pause();
    assert!(h.router.paused());
}

#[test]
fn timelocked_cap_raise_executes_after_delay_without_veto() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let id = h.router.propose_max_route_amount(&2_000_000_000);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    h.router.execute_admin_change(&id);
    // New cap is live: tightening back to baseline still instant.
    h.router.set_max_route_amount(&1_000_000_000);
}

#[test]
#[should_panic]
fn treasurer_rotation_without_possession_traps() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    // report_sig is a valid ML-DSA signature over a different message by
    // a different key: possession of the attacker key is not proven.
    h.router
        .propose_treasurer_rotation(&pk(&env, "attacker_pk"), &sig_key(&env, "report_sig"));
}

#[test]
fn admin_rotation_two_step_accept() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    // Nothing pending yet.
    assert_eq!(h.router.pending_admin(), None);
    assert_eq!(
        h.router.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    let new_admin = Address::generate(&env);
    let id = h.router.propose_admin_rotation(&new_admin);
    assert_eq!(
        h.router.try_execute_admin_change(&id),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    h.router.execute_admin_change(&id);
    // Execution only records the pending admin; acceptance is separate.
    assert_eq!(h.router.pending_admin(), Some(new_admin.clone()));
    h.router.accept_admin();
    assert_eq!(h.router.pending_admin(), None);
    // Pending is cleared: a second accept fails.
    assert_eq!(
        h.router.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
}

#[test]
#[should_panic]
fn accept_admin_without_pending_auth_traps() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    let new_admin = Address::generate(&env);
    let id = h.router.propose_admin_rotation(&new_admin);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    h.router.execute_admin_change(&id);
    // Only the pending admin can accept; no authorization traps.
    env.set_auths(&[]);
    h.router.accept_admin();
}

#[test]
fn cap_and_fee_bounds_enforced() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup(&env);
    // Cap: 1..=100_000_000_000 (10,000 USDC) on both instant and
    // timelocked paths.
    for bad in [0i128, -1, 100_000_000_001] {
        assert_eq!(
            h.router.try_set_max_route_amount(&bad),
            Err(Ok(ScrubError::LimitOutOfBounds))
        );
        assert_eq!(
            h.router.try_propose_max_route_amount(&bad),
            Err(Ok(ScrubError::LimitOutOfBounds))
        );
    }
    // Fee: 0..=10_000_000 (1 USDC).
    for bad in [-1i128, 10_000_001] {
        assert_eq!(
            h.router.try_set_cctp_max_fee(&bad),
            Err(Ok(ScrubError::LimitOutOfBounds))
        );
        assert_eq!(
            h.router.try_propose_cctp_max_fee(&bad),
            Err(Ok(ScrubError::LimitOutOfBounds))
        );
    }
    // In-bounds but above baseline stays timelocked, not instant.
    assert_eq!(
        h.router.try_set_cctp_max_fee(&700_000),
        Err(Ok(ScrubError::AdminChangeTimelocked))
    );
    // Boundary values propose and execute cleanly.
    let cap_id = h.router.propose_max_route_amount(&100_000_000_000);
    let fee_id = h.router.propose_cctp_max_fee(&10_000_000);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    h.router.execute_admin_change(&cap_id);
    h.router.execute_admin_change(&fee_id);
    // Tightening back inside the bounds is instant again.
    h.router.set_max_route_amount(&1_000_000_000);
    h.router.set_cctp_max_fee(&600_000);
    h.router.set_cctp_max_fee(&0);
}

#[test]
fn allowlist_ttl_extended_on_route_read() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let attestation_id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    assert_eq!(attestation_id, bytes_n(&env, "route_attestation_id"));
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &10_000_000);
    h.router.pause();
    h.router.unpause();
    // AllowedDest(6) entry key encoding: contracttype tuple variant.
    let dest_ttl = |env: &Env, id: &Address| {
        use soroban_sdk::testutils::storage::Persistent as _;
        env.as_contract(id, || {
            env.storage()
                .persistent()
                .get_ttl(&(soroban_sdk::Symbol::new(env, "AllowedDest"), 6u32))
        })
    };
    let initial_ttl = dest_ttl(&env, &h.router_id);
    assert!(initial_ttl > 100_000);
    // Age the entry to below the 100_000 extend threshold. A route that
    // then fails returns an error and rolls its writes back, so the
    // extension is only observable on a successful route.
    env.ledger()
        .with_mut(|li| li.sequence_number += initial_ttl - 50_000);
    assert!(dest_ttl(&env, &h.router_id) < 100_000);
    let req = RouteRequest {
        amount: 10_000_000,
        dest_domain: 6,
        vault: BytesN::from_array(&env, &[0u8; 32]),
        nonce: 1,
        expiry: 1_800_000_000,
        rail: 0,
    };
    h.router
        .route(&attestation_id, &req, &sig_key(&env, "route_sig"));
    assert!(dest_ttl(&env, &h.router_id) > 100_000);
}

fn register_router_with(env: &Env, mutate: impl FnOnce(&mut RouterConfig)) {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let mut cfg = RouterConfig {
        admin: admin.clone(),
        registry: Address::generate(env),
        quorum: Address::generate(env),
        treasurer_pk: pk(env, "treasurer_pk"),
        usdc_sac: Address::generate(env),
        cctp_messenger: Address::generate(env),
        vk: dummy_vk(env),
        max_route_amount: 1_000_000_000,
        attestation_ttl_secs: 3600,
        cctp_max_fee: 600_000,
        attestor_threshold: 2,
        recovery_delay_secs: 172_800,
        guardian: Address::generate(env),
        admin_delay_secs: 172_800,
        initial_dest_domain: 6,
        initial_vault: BytesN::from_array(env, &[0u8; 32]),
        reserve_token: env
            .register_stellar_asset_contract_v2(admin.clone())
            .address(),
        reserve_account: admin.clone(),
        reserve_decimals: 7,
    };
    mutate(&mut cfg);
    register_router(env, &cfg);
}

macro_rules! invalid_router_config_test {
    ($name:ident, $mutate:expr) => {
        #[test]
        #[should_panic]
        fn $name() {
            let env = Env::default();
            register_router_with(&env, $mutate);
        }
    };
}

invalid_router_config_test!(constructor_rejects_zero_cap, |c: &mut RouterConfig| {
    c.max_route_amount = 0
});
invalid_router_config_test!(
    constructor_rejects_cap_above_ceiling,
    |c: &mut RouterConfig| { c.max_route_amount = 100_000_000_001 }
);
invalid_router_config_test!(
    constructor_rejects_fee_above_ceiling,
    |c: &mut RouterConfig| { c.cctp_max_fee = 10_000_001 }
);
invalid_router_config_test!(
    constructor_rejects_zero_threshold,
    |c: &mut RouterConfig| { c.attestor_threshold = 0 }
);
invalid_router_config_test!(
    constructor_rejects_threshold_above_ten,
    |c: &mut RouterConfig| { c.attestor_threshold = 11 }
);
invalid_router_config_test!(
    constructor_rejects_short_attestation_ttl,
    |c: &mut RouterConfig| { c.attestation_ttl_secs = 59 }
);
invalid_router_config_test!(
    constructor_rejects_long_attestation_ttl,
    |c: &mut RouterConfig| { c.attestation_ttl_secs = 30 * 86_400 + 1 }
);
invalid_router_config_test!(
    constructor_rejects_long_admin_delay,
    |c: &mut RouterConfig| { c.admin_delay_secs = 30 * 86_400 + 1 }
);
invalid_router_config_test!(
    constructor_rejects_long_recovery_delay,
    |c: &mut RouterConfig| { c.recovery_delay_secs = 30 * 86_400 + 1 }
);

fn route_req(env: &Env, nonce: u64) -> RouteRequest {
    RouteRequest {
        amount: 10_000_000,
        dest_domain: 6,
        vault: BytesN::from_array(env, &[0u8; 32]),
        nonce,
        expiry: 1_800_000_000,
        rail: 0,
    }
}

#[test]
fn attestation_total_cap_blocks_split_routes() {
    // Epoch-5 cap is 1 USDC total. First 1 USDC route consumes it; a
    // second 1 USDC route against the same attestation is refused even
    // though each route is inside the per-route policy cap.
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let attestation_id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &30_000_000);
    h.router.route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
    let stored = h.router.get_attestation(&attestation_id).unwrap();
    assert_eq!(stored.max_total_amount, 10_000_000);
    assert_eq!(stored.routed_total, 10_000_000);
    let second = h.router.try_route(
        &attestation_id,
        &route_req(&env, 2),
        &sig_key(&env, "route_sig_nonce2"),
    );
    assert_eq!(second, Err(Ok(ScrubError::AttestationCapExceeded)));
}

#[test]
fn new_epoch_revokes_old_attestation() {
    // Epoch 6 lands while epoch 5 is still inside its TTL and cap:
    // routing against epoch 5 must fail as revoked, epoch 6 routes.
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let old_id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    let new_id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch6_ratio10000"),
        &report_for(&env, 6, "commitment_epoch6", 10_000),
        &real_proof(&env, 6),
        &signals_for(&env, "commitment_epoch6", 6, 10_000),
    );
    assert_eq!(new_id, bytes_n(&env, "attestation_epoch6_id"));
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &30_000_000);
    let stale = h
        .router
        .try_route(&old_id, &route_req(&env, 1), &sig_key(&env, "route_sig"));
    assert_eq!(stale, Err(Ok(ScrubError::AttestationRevoked)));
    h.router.route(
        &new_id,
        &route_req(&env, 3),
        &sig_key(&env, "route_epoch6_sig"),
    );
}

#[test]
#[should_panic]
fn report_signature_for_other_router_traps() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_wrong_router"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
}

#[test]
#[should_panic]
fn report_signature_for_other_network_traps() {
    let env = Env::default();
    let h = setup_real_vk(&env);
    // Same router, different network id (e.g. mainnet): testnet
    // signatures must not verify.
    env.ledger().set_network_id([7u8; 32]);
    h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
}

#[test]
#[should_panic]
fn route_signature_for_other_router_traps() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let attestation_id = h.router.submit_attestation(
        &signers_with(&env, "sig_epoch5_ratio10000"),
        &report_for(&env, 5, "commitment_epoch5", 10_000),
        &real_proof(&env, 5),
        &signals_for(&env, "commitment_epoch5", 5, 10_000),
    );
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.router_id, &30_000_000);
    h.router.route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig_wrong_router"),
    );
}

fn attest_epoch5(env: &Env, h: &Harness) -> BytesN<32> {
    h.router.submit_attestation(
        &signers_with(env, "sig_epoch5_ratio10000"),
        &report_for(env, 5, "commitment_epoch5", 10_000),
        &real_proof(env, 5),
        &signals_for(env, "commitment_epoch5", 5, 10_000),
    )
}
fn fund_router_usdc(env: &Env, h: &Harness) {
    token::StellarAssetClient::new(env, &h.usdc_id).mint(&h.router_id, &100_000_000);
}

#[test]
fn reserve_check_passes_with_funded_reserve_account() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let attestation_id = attest_epoch5(&env, &h);
    fund_router_usdc(&env, &h);
    h.router.route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
}

#[test]
fn reserve_shortfall_blocks_route() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    // Drain reserves below cap x ratio (1 USDC at $1 needs 10_000_000).
    let sink = Address::generate(&env);
    token::Client::new(&env, &h.reserve_id).transfer(&h.reserve_account, &sink, &95_000_000);
    let attestation_id = attest_epoch5(&env, &h);
    fund_router_usdc(&env, &h);
    let res = h.router.try_route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
    assert_eq!(res, Err(Ok(ScrubError::ReserveShortfall)));
}

#[test]
fn wrong_token_balance_does_not_count_as_reserves() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let sink = Address::generate(&env);
    token::Client::new(&env, &h.reserve_id).transfer(&h.reserve_account, &sink, &100_000_000);
    // A large balance of a different token in the reserve account is ignored.
    token::StellarAssetClient::new(&env, &h.usdc_id).mint(&h.reserve_account, &1_000_000_000);
    let attestation_id = attest_epoch5(&env, &h);
    fund_router_usdc(&env, &h);
    let res = h.router.try_route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
    assert_eq!(res, Err(Ok(ScrubError::ReserveShortfall)));
}

#[test]
fn stale_oracle_price_blocks_reserve_check() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk_quorum(&env, true);
    let attestation_id = attest_epoch5(&env, &h);
    fund_router_usdc(&env, &h);
    let res = h.router.try_route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
    assert_eq!(res, Err(Ok(ScrubError::StaleOracle)));
}

#[test]
fn reserves_moved_after_attestation_block_then_refill_passes() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let h = setup_real_vk(&env);
    let attestation_id = attest_epoch5(&env, &h);
    fund_router_usdc(&env, &h);
    let sink = Address::generate(&env);
    token::Client::new(&env, &h.reserve_id).transfer(&h.reserve_account, &sink, &100_000_000);
    let res = h.router.try_route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
    assert_eq!(res, Err(Ok(ScrubError::ReserveShortfall)));
    token::Client::new(&env, &h.reserve_id).transfer(&sink, &h.reserve_account, &100_000_000);
    h.router.route(
        &attestation_id,
        &route_req(&env, 1),
        &sig_key(&env, "route_sig"),
    );
}
