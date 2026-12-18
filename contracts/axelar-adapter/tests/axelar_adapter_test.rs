//! Unit tests with mock gateway / gas-service contracts that record what
//! the adapter called. These mocks only exist in tests; the deployed
//! adapter is wired to the real Axelar testnet gateway and gas service.
use scrub_axelar_adapter::{AxelarAdapter, AxelarAdapterClient, AxelarAdapterError};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, Bytes, Env, String,
};

// --- Mock Axelar gas service: records pay_gas arguments ---
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct MockToken {
    pub address: Address,
    pub amount: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MockGasError {
    Failed = 1,
}

#[contract]
pub struct MockGasService;

#[contractimpl]
impl MockGasService {
    #[allow(clippy::too_many_arguments)]
    pub fn pay_gas(
        env: Env,
        sender: Address,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
        spender: Address,
        token: MockToken,
        metadata: Bytes,
    ) -> Result<(), MockGasError> {
        let s = env.storage().instance();
        s.set(&soroban_sdk::symbol_short!("sender"), &sender);
        s.set(&soroban_sdk::symbol_short!("chain"), &destination_chain);
        s.set(&soroban_sdk::symbol_short!("dest"), &destination_address);
        s.set(&soroban_sdk::symbol_short!("payload"), &payload);
        s.set(&soroban_sdk::symbol_short!("spender"), &spender);
        s.set(&soroban_sdk::symbol_short!("token"), &token);
        s.set(&soroban_sdk::symbol_short!("meta_len"), &metadata.len());
        Ok(())
    }

    pub fn recorded_sender(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("sender"))
            .unwrap()
    }
    pub fn recorded_spender(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("spender"))
            .unwrap()
    }
    pub fn recorded_token(env: Env) -> MockToken {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("token"))
            .unwrap()
    }
    pub fn recorded_chain(env: Env) -> String {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("chain"))
            .unwrap()
    }
    pub fn recorded_payload(env: Env) -> Bytes {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("payload"))
            .unwrap()
    }
}

// --- Mock Axelar gateway: records call_contract arguments ---
#[contract]
pub struct MockGateway;

#[contractimpl]
impl MockGateway {
    pub fn call_contract(
        env: Env,
        caller: Address,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
    ) {
        let s = env.storage().instance();
        s.set(&soroban_sdk::symbol_short!("caller"), &caller);
        s.set(&soroban_sdk::symbol_short!("chain"), &destination_chain);
        s.set(&soroban_sdk::symbol_short!("dest"), &destination_address);
        s.set(&soroban_sdk::symbol_short!("payload"), &payload);
    }

    pub fn recorded_caller(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("caller"))
            .unwrap()
    }
    pub fn recorded_chain(env: Env) -> String {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("chain"))
            .unwrap()
    }
    pub fn recorded_dest(env: Env) -> String {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("dest"))
            .unwrap()
    }
    pub fn recorded_payload(env: Env) -> Bytes {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("payload"))
            .unwrap()
    }
}

fn setup(env: &Env) -> (Address, Address, Address, Address, AxelarAdapterClient<'_>) {
    env.mock_all_auths();
    let owner = Address::generate(env);
    let gateway_id = env.register(MockGateway, ());
    let gas_id = env.register(MockGasService, ());
    let xlm = Address::generate(env);
    let adapter_id = env.register(AxelarAdapter, (&owner, &gateway_id, &gas_id, &xlm));
    let client = AxelarAdapterClient::new(env, &adapter_id);
    (adapter_id, gateway_id, gas_id, xlm, client)
}

#[test]
fn send_route_message_pays_gas_and_calls_gateway_with_same_values() {
    let env = Env::default();
    let (adapter_id, gateway_id, gas_id, xlm, client) = setup(&env);
    let sender = Address::generate(&env);
    let chain = String::from_str(&env, "base-sepolia");
    let dest = String::from_str(&env, "0xB0896bc89c2292ee22089c87164A48ede14ec9ac");
    let payload = Bytes::from_array(&env, &[7u8; 32]); // Scrub route id bytes

    client.send_route_message(&sender, &chain, &dest, &payload, &1_730_000);

    // Gas service: adapter is the sender, caller pays/refunds, XLM token.
    let gas = MockGasServiceClient::new(&env, &gas_id);
    assert_eq!(gas.recorded_sender(), adapter_id);
    assert_eq!(gas.recorded_spender(), sender);
    assert_eq!(
        gas.recorded_token(),
        MockToken {
            address: xlm,
            amount: 1_730_000
        }
    );
    assert_eq!(gas.recorded_chain(), chain);
    assert_eq!(gas.recorded_payload(), payload);

    // Gateway: adapter is the caller, same destination and payload.
    let gateway = MockGatewayClient::new(&env, &gateway_id);
    assert_eq!(gateway.recorded_caller(), adapter_id);
    assert_eq!(gateway.recorded_chain(), chain);
    assert_eq!(gateway.recorded_dest(), dest);
    assert_eq!(gateway.recorded_payload(), payload);
}

#[test]
fn getters_return_constructor_addresses() {
    let env = Env::default();
    let (_adapter_id, gateway_id, gas_id, xlm, client) = setup(&env);
    assert_eq!(client.gateway(), gateway_id);
    assert_eq!(client.gas_service(), gas_id);
    assert_eq!(client.xlm_token(), xlm);
}

#[test]
fn rejects_non_positive_gas_empty_destination_and_empty_payload() {
    let env = Env::default();
    let (_adapter_id, _gateway_id, _gas_id, _xlm, client) = setup(&env);
    let sender = Address::generate(&env);
    let chain = String::from_str(&env, "base-sepolia");
    let dest = String::from_str(&env, "0xB0896bc89c2292ee22089c87164A48ede14ec9ac");
    let payload = Bytes::from_array(&env, &[7u8; 32]);

    let err = client
        .try_send_route_message(&sender, &chain, &dest, &payload, &0)
        .err()
        .unwrap()
        .ok()
        .unwrap();
    assert_eq!(err, AxelarAdapterError::InvalidGasAmount);

    let empty = String::from_str(&env, "");
    let err = client
        .try_send_route_message(&sender, &empty, &dest, &payload, &100)
        .err()
        .unwrap()
        .ok()
        .unwrap();
    assert_eq!(err, AxelarAdapterError::EmptyDestination);

    let err = client
        .try_send_route_message(&sender, &chain, &dest, &Bytes::new(&env), &100)
        .err()
        .unwrap()
        .ok()
        .unwrap();
    assert_eq!(err, AxelarAdapterError::EmptyPayload);
}
