#![no_std]
#![allow(deprecated)] // events().publish is fine for audit trail; contractevent migration is cosmetic
//! MOCKED Axelar and LayerZero rails. These record a deterministic transfer
//! id and emit a MOCKED event. They move no funds and must never be
//! described as real. The real rail is Circle CCTP, called by the router.
use soroban_sdk::{contract, contractimpl, symbol_short, Bytes, BytesN, Env};

#[contract]
pub struct MockRails;

#[contractimpl]
impl MockRails {
    /// rail_kind: 1 = Axelar MOCKED, 2 = LayerZero MOCKED.
    pub fn send_mock(
        env: Env,
        rail_kind: u32,
        route_id: BytesN<32>,
        amount: i128,
        dest_domain: u32,
        vault: BytesN<32>,
    ) -> BytesN<32> {
        let mut preimage = Bytes::from_slice(&env, b"SCRUB:MOCKED-RAIL:");
        preimage.extend_from_slice(&rail_kind.to_be_bytes());
        preimage.extend_from_slice(&route_id.to_array());
        preimage.extend_from_slice(&amount.to_be_bytes());
        preimage.extend_from_slice(&dest_domain.to_be_bytes());
        preimage.extend_from_slice(&vault.to_array());
        let transfer_id = env.crypto().sha256(&preimage).to_bytes();
        env.events().publish(
            (symbol_short!("rail"), symbol_short!("MOCKED")),
            (rail_kind, route_id, transfer_id.clone()),
        );
        transfer_id
    }

    /// Always reports MOCKED status; there is no real delivery behind this.
    pub fn status_mocked(_env: Env, _transfer_id: BytesN<32>) -> soroban_sdk::Symbol {
        symbol_short!("MOCKED")
    }
}
