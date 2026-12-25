use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient, InitialAttestor};
use scrub_common::ScrubError;
use soroban_sdk::testutils::Ledger as _;
use soroban_sdk::{testutils::Address as _, Address, BytesN, Env};
fn hex_decode(s: &str) -> std::vec::Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn fixture(env: &Env, key: &str) -> soroban_sdk::Bytes {
    let raw = include_str!("../../router/tests/router_fixture.json");
    let start = raw.find(&format!("\"{}\": \"", key)).unwrap() + key.len() + 5;
    let end = raw[start..].find('"').unwrap() + start;
    soroban_sdk::Bytes::from_slice(env, &hex_decode(&raw[start..end]))
}
#[test]
fn initial_add_rotate_deactivate_and_guardian_veto() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let mut pk_arr = [0u8; 1952];
    fixture(&env, "attestor_pk").copy_into_slice(&mut pk_arr);
    let pk1 = BytesN::from_array(&env, &pk_arr);
    let mut sig_arr = [0u8; 3309];
    fixture(&env, "possession_sig").copy_into_slice(&mut sig_arr);
    let possession = BytesN::from_array(&env, &sig_arr);
    let pk2 = BytesN::from_array(&env, &[2u8; 1952]);
    let initial = soroban_sdk::vec![
        &env,
        InitialAttestor {
            attestor_id: 1,
            public_key: pk1.clone(),
            possession_sig: possession.clone(),
        },
    ];
    let id = env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
    let client = AttestorRegistryClient::new(&env, &id);
    assert!(client.is_active(&1, &pk1));
    assert!(!client.is_active(&1, &pk2));
    // Rotation is timelocked: propose, too early, veto, wait, execute fails.
    let change = client.propose_rotate_key(&1, &pk1, &possession);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    client.veto_admin_change(&change);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    assert!(client.is_active(&1, &pk1));
    // Deactivation is tightening: instant.
    client.deactivate(&1);
    assert!(!client.is_active(&1, &pk1));
}
