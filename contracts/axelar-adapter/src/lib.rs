#![no_std]
#![allow(deprecated)] // events().publish matches the other Scrub contracts
//! Real Axelar GMP rail adapter for Scrub (Stellar testnet, Amplifier).
//!
//! Unlike `contracts/mock-rails` (MOCKED, moves nothing), this contract calls
//! the live Axelar gateway and gas service deployed on Stellar testnet:
//!   chain name   stellar-2026-q1-2
//!   gateway      CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3
//!   gas service  CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV
//!   XLM SAC      CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
//! (addresses are constructor args, so a testnet reset only needs a redeploy;
//! see https://docs.axelar.dev/gmp/integrations/stellar/intro)
//!
//! The Axelar crates (`stellar-axelar-*` 2.0.1) target soroban-sdk 25 while
//! this workspace is on soroban-sdk 30, so the gateway / gas-service
//! interfaces are declared locally with `#[contractclient]` instead of
//! depending on those crates. Signatures follow the Axelar contract
//! reference: https://docs.axelar.dev/gmp/integrations/stellar/gmp-contracts
//!
//! Send flow (one transaction, per Axelar docs):
//!   1. `pay_gas` on the gas service: this contract is the sender, `sender`
//!      (the caller) pays in XLM stroops and receives any refund.
//!   2. `call_contract` on the gateway with the same destination chain,
//!      destination address and payload; the gateway emits
//!      `contract_called`, which Axelar verifies and routes.
//!
//! Scope, honestly: this sends a real GMP message. It does not move tokens
//! (no ITS / call_contract_with_token) and the destination contract only
//! executes if it implements Axelar's executable interface. The Scrub route
//! payload (the 32-byte route id) is carried as the message payload.
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, Address,
    Bytes, Env, String,
};

/// Axelar `Token` struct: { address, amount } in the token's smallest unit
/// (XLM stroops, 7 decimals).
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct AxelarToken {
    pub address: Address,
    pub amount: i128,
}

/// Error type for the gas service's `Result<(), ContractError>` return.
/// The exact Axelar variants are not mirrored; any non-zero code surfaces
/// as a contract error and fails the whole send, which is the safe outcome.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AxelarGasError {
    GasServiceError = 1,
}

/// Axelar gateway messaging interface (subset Scrub uses).
#[contractclient(name = "AxelarGatewayClient")]
pub trait AxelarGateway {
    /// Sends a message. `caller` must authorize: this contract passes its
    /// own address, so the gateway records the adapter as the sender.
    fn call_contract(
        env: Env,
        caller: Address,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
    );
}

/// Axelar gas service interface (subset Scrub uses).
#[contractclient(name = "AxelarGasServiceClient")]
pub trait AxelarGasService {
    /// Pays gas for a message, before `call_contract`. `sender` is the
    /// address that calls the gateway (this contract); `spender` must
    /// authorize the payment and receives any refund. Destination chain,
    /// destination address and payload must match the gateway call.
    #[allow(clippy::too_many_arguments)]
    fn pay_gas(
        env: Env,
        sender: Address,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
        spender: Address,
        token: AxelarToken,
        metadata: Bytes,
    ) -> Result<(), AxelarGasError>;
}

#[derive(Clone)]
#[contracttype]
enum DataKey {
    Owner,
    Gateway,
    GasService,
    XlmToken,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AxelarAdapterError {
    InvalidGasAmount = 1,
    EmptyDestination = 2,
    EmptyPayload = 3,
}

#[contract]
pub struct AxelarAdapter;

#[contractimpl]
impl AxelarAdapter {
    pub fn __constructor(
        env: Env,
        owner: Address,
        gateway: Address,
        gas_service: Address,
        xlm_token: Address,
    ) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Owner, &owner);
        storage.set(&DataKey::Gateway, &gateway);
        storage.set(&DataKey::GasService, &gas_service);
        storage.set(&DataKey::XlmToken, &xlm_token);
    }

    pub fn owner(env: Env) -> Address {
        Self::get(&env, &DataKey::Owner)
    }

    pub fn gateway(env: Env) -> Address {
        Self::get(&env, &DataKey::Gateway)
    }

    pub fn gas_service(env: Env) -> Address {
        Self::get(&env, &DataKey::GasService)
    }

    pub fn xlm_token(env: Env) -> Address {
        Self::get(&env, &DataKey::XlmToken)
    }

    /// Send one real Axelar GMP message carrying a Scrub route payload.
    ///
    /// `sender` pays `gas_amount` XLM stroops to the Axelar gas service
    /// (and gets any refund) and must authorize the call. The gateway call
    /// itself is made by this contract. Estimate `gas_amount` off-chain
    /// (Axelarscan `estimateGasFee`, source chain `stellar-2026-q1-2`)
    /// right before sending; without enough gas the message is not relayed.
    pub fn send_route_message(
        env: Env,
        sender: Address,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
        gas_amount: i128,
    ) -> Result<(), AxelarAdapterError> {
        env.storage().instance().extend_ttl(100_000, 535_679);
        sender.require_auth();
        if gas_amount <= 0 {
            return Err(AxelarAdapterError::InvalidGasAmount);
        }
        if destination_chain.is_empty() || destination_address.is_empty() {
            return Err(AxelarAdapterError::EmptyDestination);
        }
        if payload.is_empty() {
            return Err(AxelarAdapterError::EmptyPayload);
        }
        env.storage().instance().extend_ttl(100_000, 200_000);

        let this = env.current_contract_address();
        let gas_service = AxelarGasServiceClient::new(&env, &Self::gas_service(env.clone()));
        let gateway = AxelarGatewayClient::new(&env, &Self::gateway(env.clone()));

        // 1. Pay gas first, with the same values as the gateway call.
        gas_service.pay_gas(
            &this,
            &destination_chain,
            &destination_address,
            &payload,
            &sender,
            &AxelarToken {
                address: Self::xlm_token(env.clone()),
                amount: gas_amount,
            },
            &Bytes::new(&env),
        );

        // 2. Call the gateway; emits `contract_called` for Axelar to route.
        gateway.call_contract(&this, &destination_chain, &destination_address, &payload);

        env.events().publish(
            (symbol_short!("scrub"), symbol_short!("axelar")),
            (sender, destination_chain, destination_address, gas_amount),
        );
        Ok(())
    }

    fn get(env: &Env, key: &DataKey) -> Address {
        env.storage().instance().get(key).unwrap()
    }
}
