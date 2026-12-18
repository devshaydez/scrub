use scrub_mock_rails::{MockRails, MockRailsClient};
use soroban_sdk::{BytesN, Env};

#[test]
fn mock_rails_deterministic_and_labeled() {
    let env = Env::default();
    let id = env.register(MockRails, ());
    let client = MockRailsClient::new(&env, &id);
    let route_id = BytesN::from_array(&env, &[9u8; 32]);
    let vault = BytesN::from_array(&env, &[3u8; 32]);
    let a = client.send_mock(&1, &route_id, &1_000_000, &6, &vault);
    let b = client.send_mock(&1, &route_id, &1_000_000, &6, &vault);
    let c = client.send_mock(&2, &route_id, &1_000_000, &6, &vault);
    assert_eq!(a, b);
    assert_ne!(a, c);
    assert_eq!(
        client.status_mocked(&a),
        soroban_sdk::symbol_short!("MOCKED")
    );
}
