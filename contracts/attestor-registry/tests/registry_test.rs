use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient};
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
fn add_rotate_deactivate() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(AttestorRegistry, (&admin,));
    let client = AttestorRegistryClient::new(&env, &id);
    let mut pk_arr = [0u8; 1952];
    fixture(&env, "attestor_pk").copy_into_slice(&mut pk_arr);
    let pk1 = BytesN::from_array(&env, &pk_arr);
    let mut sig_arr = [0u8; 3309];
    fixture(&env, "possession_sig").copy_into_slice(&mut sig_arr);
    let possession = BytesN::from_array(&env, &sig_arr);
    let pk2 = BytesN::from_array(&env, &[2u8; 1952]);
    assert!(!client.is_active(&1, &pk1));
    client.add_attestor(&1, &pk1, &possession);
    assert!(client.is_active(&1, &pk1));
    assert!(!client.is_active(&1, &pk2));
    client.rotate_key(&1, &pk2);
    assert!(!client.is_active(&1, &pk1));
    assert!(client.is_active(&1, &pk2));
    assert_eq!(client.get_attestor(&1).unwrap().version, 2);
    client.deactivate(&1);
    assert!(!client.is_active(&1, &pk2));
}
