#![no_std]
#![allow(deprecated)] // events().publish matches the other Scrub contracts
//! Real LayerZero V2 rail adapter for Scrub (Stellar testnet).
//!
//! Unlike `contracts/mock-rails` (MOCKED, moves nothing), this contract is a
//! minimal LayerZero OApp: it calls the live EndpointV2 deployed on Stellar
//! testnet and pays the real messaging fee in testnet XLM.
//!   endpoint  CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV (EID 40600)
//!   ULN302    CCMLPCAWCPIIMXOHJJKU3NZLOFTT2O6QTB2UUFPN6SEHLK35QRHVKKMB
//!   executor  CCAVZ7ESAV3PDJ6PISRCXVZCXFFH4NGI7K7MVMZZDR33LC5AD3UPZATT
//!   XLM SAC   CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
//! (endpoint / native token are constructor args, so a testnet reset only
//! needs a redeploy; see https://docs.layerzero.network/v2/developers/stellar/oapp/overview
//! and https://metadata.layerzero-api.com/v1/metadata/deployments)
//!
//! The LayerZero OApp crates / `#[oapp]` macros target soroban-sdk 25 while
//! this workspace is on soroban-sdk 30, so the EndpointV2 interface is
//! declared locally with `#[contractclient]` instead of depending on those
//! crates. Signatures follow the published TypeScript bindings
//! (`@layerzerolabs/lz-v2-stellar-sdk`, generated/endpoint) and the docs.
//! The endpoint rejects account (G-address) senders (ULN302 error #17:
//! "Sender address must be a contract"), which is why this adapter exists:
//! the adapter contract is the OApp sender.
//!
//! Send flow (one transaction):
//!   1. look up the trusted peer (bytes32) registered for `dst_eid`;
//!   2. `endpoint.quote(this, params)` for the native (XLM) fee;
//!   3. pull exactly that fee from `payer` and forward it to the endpoint
//!      (Stellar has no msg.value: the fee must sit at the endpoint before
//!      `send`, per the LayerZero Stellar FAQ);
//!   4. `endpoint.send(this, params, refund = payer)` and record the
//!      returned GUID / nonce.
//!
//! Receive flow: `lz_receive` checks the origin sender against the peer
//! registered for `src_eid`, calls `endpoint.clear(...)` to mark the payload
//! delivered, and records the GUID. `allow_initialize_path` / `next_nonce`
//! follow the OApp receiver interface.
//!
//! Scope, honestly: this sends (and can receive) a real LayerZero message
//! carrying an arbitrary payload (the Scrub route id). It does not move
//! tokens; delivery executes whatever `lzReceive` the destination peer
//! implements. DVN / executor configuration is set explicitly on the
//! endpoint by the delegate (see scripts/layerzero-send.mjs), not baked
//! into this contract.
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, token,
    Address, Bytes, BytesN, Env, Vec,
};

/// LayerZero `MessagingParams` (endpoint `quote` / `send` argument).
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct MessagingParams {
    pub dst_eid: u32,
    pub message: Bytes,
    pub options: Bytes,
    pub pay_in_zro: bool,
    pub receiver: BytesN<32>,
}

/// LayerZero `MessagingFee`: native (XLM stroops) + ZRO breakdown.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct MessagingFee {
    pub native_fee: i128,
    pub zro_fee: i128,
}

/// LayerZero `MessagingReceipt` returned by `endpoint.send`.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct MessagingReceipt {
    pub fee: MessagingFee,
    pub guid: BytesN<32>,
    pub nonce: u64,
}

/// LayerZero `Origin` identifying an inbound message's source pathway.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Origin {
    pub nonce: u64,
    pub sender: BytesN<32>,
    pub src_eid: u32,
}

/// LayerZero `SetConfigParam` for `endpoint.set_config` (DVN / executor).
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct SetConfigParam {
    pub config: Bytes,
    pub config_type: u32,
    pub eid: u32,
}

/// EndpointV2 interface (subset Scrub uses), declared locally; see module
/// docs for why. `sender` / `oapp` are always this contract's address, so
/// the endpoint's `require_auth` on them is satisfied by the invoker.
#[contractclient(name = "EndpointV2Client")]
pub trait EndpointV2 {
    fn eid(env: Env) -> u32;
    fn native_token(env: Env) -> Address;
    fn quote(env: Env, sender: Address, params: MessagingParams) -> MessagingFee;
    fn send(
        env: Env,
        sender: Address,
        params: MessagingParams,
        refund_address: Address,
    ) -> MessagingReceipt;
    fn set_delegate(env: Env, oapp: Address, new_delegate: Option<Address>);
    fn set_config(
        env: Env,
        caller: Address,
        oapp: Address,
        lib: Address,
        params: Vec<SetConfigParam>,
    );
    fn clear(
        env: Env,
        caller: Address,
        origin: Origin,
        receiver: Address,
        guid: BytesN<32>,
        message: Bytes,
    );
}

#[derive(Clone)]
#[contracttype]
enum DataKey {
    Admin,
    Endpoint,
    NativeToken,
    Peer(u32),
    SentCount,
    LastGuid,
    ReceivedCount,
    LastReceivedGuid,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum LayerZeroAdapterError {
    PeerNotSet = 1,
    FeeAboveMax = 2,
    ZroFeeNotSupported = 3,
    EmptyMessage = 4,
    UntrustedPeer = 5,
}

#[contract]
pub struct LayerZeroAdapter;

#[contractimpl]
impl LayerZeroAdapter {
    pub fn __constructor(env: Env, admin: Address, endpoint: Address, native_token: Address) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Endpoint, &endpoint);
        storage.set(&DataKey::NativeToken, &native_token);
        storage.set(&DataKey::SentCount, &0u64);
        storage.set(&DataKey::ReceivedCount, &0u64);
    }

    fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey) -> T {
        env.storage().instance().get(key).unwrap()
    }

    fn require_admin(env: &Env) {
        Self::admin(env.clone()).require_auth();
    }

    fn endpoint_client(env: &Env) -> EndpointV2Client<'_> {
        EndpointV2Client::new(env, &Self::endpoint(env.clone()))
    }

    pub fn admin(env: Env) -> Address {
        Self::get(&env, &DataKey::Admin)
    }

    pub fn endpoint(env: Env) -> Address {
        Self::get(&env, &DataKey::Endpoint)
    }

    pub fn native_token(env: Env) -> Address {
        Self::get(&env, &DataKey::NativeToken)
    }

    /// Trusted peer (bytes32) registered for a remote EID, if any.
    pub fn peer(env: Env, eid: u32) -> Option<BytesN<32>> {
        env.storage().persistent().get(&DataKey::Peer(eid))
    }

    pub fn sent_count(env: Env) -> u64 {
        Self::get(&env, &DataKey::SentCount)
    }

    pub fn last_guid(env: Env) -> Option<BytesN<32>> {
        env.storage().instance().get(&DataKey::LastGuid)
    }

    pub fn received_count(env: Env) -> u64 {
        Self::get(&env, &DataKey::ReceivedCount)
    }

    pub fn last_received_guid(env: Env) -> Option<BytesN<32>> {
        env.storage().instance().get(&DataKey::LastReceivedGuid)
    }

    /// Register (or clear, with `None`) the trusted peer for a remote EID.
    /// For an EVM peer this is the 20-byte address left-padded to bytes32.
    pub fn set_peer(env: Env, eid: u32, peer: Option<BytesN<32>>) {
        env.storage().instance().extend_ttl(100_000, 535_679);
        Self::require_admin(&env);
        match peer {
            Some(peer) => {
                env.storage().persistent().set(&DataKey::Peer(eid), &peer);
                env.storage()
                    .persistent()
                    .extend_ttl(&DataKey::Peer(eid), 100_000, 200_000);
            }
            None => env.storage().persistent().remove(&DataKey::Peer(eid)),
        }
        env.events()
            .publish((symbol_short!("scrub"), symbol_short!("lz_peer")), eid);
    }

    /// Make `delegate` (the admin) the endpoint delegate for this OApp, so
    /// it can call `endpoint.set_config` / `set_send_library` on our behalf.
    /// The endpoint authorizes this because the adapter itself is the caller.
    pub fn set_delegate(env: Env, delegate: Address) {
        env.storage().instance().extend_ttl(100_000, 535_679);
        Self::require_admin(&env);
        let this = env.current_contract_address();
        Self::endpoint_client(&env).set_delegate(&this, &Some(delegate));
    }

    fn params(
        env: &Env,
        dst_eid: u32,
        message: Bytes,
        options: Bytes,
    ) -> Result<MessagingParams, LayerZeroAdapterError> {
        if message.is_empty() {
            return Err(LayerZeroAdapterError::EmptyMessage);
        }
        let receiver = Self::peer(env.clone(), dst_eid).ok_or(LayerZeroAdapterError::PeerNotSet)?;
        Ok(MessagingParams {
            dst_eid,
            message,
            options,
            pay_in_zro: false,
            receiver,
        })
    }

    /// Quote the native (XLM stroop) fee for a message to the peer on
    /// `dst_eid`, without sending. `options` are LayerZero type-3 execution
    /// options (e.g. an lzReceive gas option for the destination).
    pub fn quote_message(
        env: Env,
        dst_eid: u32,
        message: Bytes,
        options: Bytes,
    ) -> Result<MessagingFee, LayerZeroAdapterError> {
        let params = Self::params(&env, dst_eid, message, options)?;
        let this = env.current_contract_address();
        Ok(Self::endpoint_client(&env).quote(&this, &params))
    }

    /// Send one real LayerZero message to the peer on `dst_eid`.
    /// `payer` authorizes and pays the quoted native fee (capped by
    /// `max_native_fee` stroops) and receives any endpoint refund.
    pub fn send_message(
        env: Env,
        payer: Address,
        dst_eid: u32,
        message: Bytes,
        options: Bytes,
        max_native_fee: i128,
    ) -> Result<MessagingReceipt, LayerZeroAdapterError> {
        env.storage().instance().extend_ttl(100_000, 535_679);
        payer.require_auth();
        env.storage().instance().extend_ttl(100_000, 200_000);
        let params = Self::params(&env, dst_eid, message, options)?;
        let this = env.current_contract_address();
        let endpoint = Self::endpoint_client(&env);

        let fee = endpoint.quote(&this, &params);
        if fee.zro_fee != 0 {
            return Err(LayerZeroAdapterError::ZroFeeNotSupported);
        }
        if fee.native_fee > max_native_fee {
            return Err(LayerZeroAdapterError::FeeAboveMax);
        }

        // Fee must be at the endpoint before `send` (no msg.value on Stellar).
        if fee.native_fee > 0 {
            let native = token::Client::new(&env, &Self::native_token(env.clone()));
            native.transfer(&payer, &this, &fee.native_fee);
            native.transfer(&this, Self::endpoint(env.clone()), &fee.native_fee);
        }

        let receipt = endpoint.send(&this, &params, &payer);
        let count = Self::sent_count(env.clone()) + 1;
        env.storage().instance().set(&DataKey::SentCount, &count);
        env.storage()
            .instance()
            .set(&DataKey::LastGuid, &receipt.guid);
        env.events().publish(
            (symbol_short!("scrub"), symbol_short!("lz_send")),
            (dst_eid, receipt.guid.clone(), receipt.nonce, fee.native_fee),
        );
        Ok(receipt)
    }

    // ---- OApp receiver interface ----

    /// Whether a pathway may be initialized (peer registered for src EID).
    pub fn allow_initialize_path(env: Env, origin: Origin) -> bool {
        Self::peer(env, origin.src_eid) == Some(origin.sender)
    }

    /// Ordered-delivery nonce; 0 = unordered (default OApp behaviour).
    pub fn next_nonce(_env: Env, _src_eid: u32, _sender: BytesN<32>) -> u64 {
        0
    }

    /// Inbound delivery from the executor: verify peer, clear the payload
    /// at the endpoint, record the GUID.
    pub fn lz_receive(
        env: Env,
        origin: Origin,
        guid: BytesN<32>,
        message: Bytes,
        executor: Address,
        _extra_data: Bytes,
    ) -> Result<(), LayerZeroAdapterError> {
        env.storage().instance().extend_ttl(100_000, 535_679);
        executor.require_auth();
        if Self::peer(env.clone(), origin.src_eid) != Some(origin.sender.clone()) {
            return Err(LayerZeroAdapterError::UntrustedPeer);
        }
        let this = env.current_contract_address();
        Self::endpoint_client(&env).clear(&this, &origin, &this, &guid, &message);
        let count = Self::received_count(env.clone()) + 1;
        env.storage()
            .instance()
            .set(&DataKey::ReceivedCount, &count);
        env.storage()
            .instance()
            .set(&DataKey::LastReceivedGuid, &guid);
        env.events().publish(
            (symbol_short!("scrub"), symbol_short!("lz_recv")),
            (origin.src_eid, guid, origin.nonce),
        );
        Ok(())
    }
}
