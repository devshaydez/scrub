//! Adapter tests against a mock EndpointV2 (the live endpoint is exercised
//! by scripts/layerzero-send.mjs on Stellar testnet).
use scrub_layerzero_adapter::{
    LayerZeroAdapter, LayerZeroAdapterClient, MessagingFee, MessagingParams, MessagingReceipt,
    Origin, SetConfigParam,
};
use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, token, Address, Bytes, BytesN, Env, Vec,
};

const FEE: i128 = 2_092_168; // ~live quote to Base Sepolia, stroops

#[contract]
pub struct MockEndpoint;

#[contractimpl]
impl MockEndpoint {
    pub fn eid(_env: Env) -> u32 {
        40600
    }
    pub fn native_token(env: Env) -> Address {
        env.storage().instance().get(&0u32).unwrap()
    }
    pub fn set_native(env: Env, native: Address) {
        env.storage().instance().set(&0u32, &native);
    }
    pub fn quote(_env: Env, _sender: Address, _params: MessagingParams) -> MessagingFee {
        MessagingFee {
            native_fee: FEE,
            zro_fee: 0,
        }
    }
    pub fn send(
        env: Env,
        _sender: Address,
        params: MessagingParams,
        _refund_address: Address,
    ) -> MessagingReceipt {
        // Fee must already sit at the endpoint when send is called.
        let native = token::Client::new(&env, &Self::native_token(env.clone()));
        assert_eq!(native.balance(&env.current_contract_address()), FEE);
        MessagingReceipt {
            fee: MessagingFee {
                native_fee: FEE,
                zro_fee: 0,
            },
            guid: env.crypto().sha256(&params.message).to_bytes(),
            nonce: 1,
        }
    }
    pub fn set_delegate(_env: Env, _oapp: Address, _new_delegate: Option<Address>) {}
    pub fn set_config(
        _env: Env,
        _caller: Address,
        _oapp: Address,
        _lib: Address,
        _params: Vec<SetConfigParam>,
    ) {
    }
    pub fn clear(
        _env: Env,
        _caller: Address,
        _origin: Origin,
        _receiver: Address,
        _guid: BytesN<32>,
        _message: Bytes,
    ) {
    }
}

fn setup() -> (Env, LayerZeroAdapterClient<'static>, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let payer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let native = sac.address();
    token::StellarAssetClient::new(&env, &native).mint(&payer, &10_000_000);
    let endpoint = env.register(MockEndpoint, ());
    MockEndpointClient::new(&env, &endpoint).set_native(&native);
    let adapter_id = env.register(LayerZeroAdapter, (admin, endpoint, native.clone()));
    let client = LayerZeroAdapterClient::new(&env, &adapter_id);
    (env, client, payer, native)
}

#[test]
fn send_pays_fee_to_endpoint_and_records_guid() {
    let (env, client, payer, native) = setup();
    let peer = BytesN::from_array(&env, &[7u8; 32]);
    client.set_peer(&40245, &Some(peer.clone()));
    assert_eq!(client.peer(&40245), Some(peer));

    let message = Bytes::from_slice(&env, b"scrub-route");
    let options = Bytes::from_slice(&env, &[0, 3, 1, 0, 17, 1]);
    let fee = client.quote_message(&40245, &message, &options);
    assert_eq!(fee.native_fee, FEE);

    let receipt = client.send_message(&payer, &40245, &message, &options, &FEE);
    assert_eq!(receipt.nonce, 1);
    assert_eq!(receipt.fee.native_fee, FEE);
    assert_eq!(client.sent_count(), 1);
    assert_eq!(client.last_guid(), Some(receipt.guid));
    // Payer paid exactly the fee; adapter holds nothing.
    let token_client = token::Client::new(&env, &native);
    assert_eq!(token_client.balance(&payer), 10_000_000 - FEE);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn send_without_peer_or_above_max_fee_fails() {
    let (env, client, payer, _native) = setup();
    let message = Bytes::from_slice(&env, b"scrub-route");
    let options = Bytes::new(&env);
    assert!(client
        .try_send_message(&payer, &40245, &message, &options, &FEE)
        .is_err());
    client.set_peer(&40245, &Some(BytesN::from_array(&env, &[7u8; 32])));
    assert!(client
        .try_send_message(&payer, &40245, &message, &options, &(FEE - 1))
        .is_err());
    assert_eq!(client.sent_count(), 0);
}

#[test]
fn lz_receive_checks_peer_and_records() {
    let (env, client, _payer, _native) = setup();
    let peer = BytesN::from_array(&env, &[9u8; 32]);
    client.set_peer(&40245, &Some(peer.clone()));
    let executor = Address::generate(&env);
    let guid = BytesN::from_array(&env, &[3u8; 32]);
    let origin = Origin {
        nonce: 1,
        sender: peer,
        src_eid: 40245,
    };
    assert!(client.allow_initialize_path(&origin));
    client.lz_receive(
        &origin,
        &guid,
        &Bytes::from_slice(&env, b"hi"),
        &executor,
        &Bytes::new(&env),
    );
    assert_eq!(client.received_count(), 1);
    assert_eq!(client.last_received_guid(), Some(guid));

    let bad = Origin {
        nonce: 2,
        sender: BytesN::from_array(&env, &[1u8; 32]),
        src_eid: 40245,
    };
    assert!(!client.allow_initialize_path(&bad));
    assert!(client
        .try_lz_receive(
            &bad,
            &BytesN::from_array(&env, &[4u8; 32]),
            &Bytes::from_slice(&env, b"hi"),
            &executor,
            &Bytes::new(&env),
        )
        .is_err());
}
