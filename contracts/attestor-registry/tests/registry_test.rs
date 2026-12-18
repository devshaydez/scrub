use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient};
use soroban_sdk::{testutils::Address as _, Address, BytesN, Env};

#[test]
fn add_rotate_deactivate() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(AttestorRegistry, (&admin,));
    let client = AttestorRegistryClient::new(&env, &id);
    let pk1 = BytesN::from_array(&env, &[1u8; 1952]);
    let pk2 = BytesN::from_array(&env, &[2u8; 1952]);
    assert!(!client.is_active(&1, &pk1));
    client.add_attestor(&1, &pk1);
    assert!(client.is_active(&1, &pk1));
    assert!(!client.is_active(&1, &pk2));
    client.rotate_key(&1, &pk2);
    assert!(!client.is_active(&1, &pk1));
    assert!(client.is_active(&1, &pk2));
    assert_eq!(client.get_attestor(&1).unwrap().version, 2);
    client.deactivate(&1);
    assert!(!client.is_active(&1, &pk2));
}
