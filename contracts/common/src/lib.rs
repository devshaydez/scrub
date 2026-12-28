#![no_std]
//! Shared types, errors, message layouts and Groth16 BN254 verification for Scrub.
//! Message byte layouts here MUST match cli/ (documented in cli/README.md).
use soroban_sdk::{
    contractclient, contracterror, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Address, Bytes, BytesN, Env, String, Symbol, Vec, I256, U256,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ScrubError {
    AttestorInactive = 1,
    BadProof = 2,
    CommitmentMismatch = 3,
    QuorumFailed = 4,
    StaleOracle = 5,
    NonceUsed = 6,
    Expired = 7,
    PolicyLimit = 8,
    Paused = 9,
    AttestationNotFound = 10,
    AttestationExpired = 11,
    InvalidAmount = 12,
    DestinationNotAllowed = 13,
    VaultNotAllowed = 14,
    OracleUnavailable = 15,
    PythNotConfigured = 16,
    AlreadyInitialized = 17,
    InvalidPublicSignals = 18,
    PegBroken = 19,
    ThresholdNotMet = 20,
    DuplicateSigner = 21,
    RailNotAllowed = 22,
    LimitOutOfBounds = 23,
    EpochReplay = 24,
    ReserveRatioTooLow = 25,
    RecoveryNotFound = 26,
    RecoveryTooEarly = 27,
    AdminChangeNotFound = 28,
    AdminChangeTooEarly = 29,
    AdminChangeTimelocked = 30,
    AttestorExists = 31,
    AttestationCapExceeded = 32,
    AttestationRevoked = 33,
    ReserveShortfall = 34,
}
// Note: there is deliberately no BadSignature error. CAP-87
// env.crypto().ml_dsa_65_verify panics/traps on an invalid signature.

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Report {
    pub epoch: u64,
    /// Valuation price the attestor used to value the reserve balances in
    /// USD terms (BTC/USD on testnet, the volatile collateral pair all
    /// three free feeds serve), scaled by 1e7. The oracle quorum verifies
    /// this price independently; it does not verify fund NAV directly.
    pub valuation_price: i128,
    pub commitment: BytesN<32>,
    pub min_ratio_bps: u32,
    /// Total USDC stroops this attestation may ever route, across every
    /// route against it. The reserves circuit proves this is no greater
    /// than the liabilities the reserves cover, and the router tracks
    /// the routed total against it (`AttestationCapExceeded` #32).
    pub max_total_amount: i128,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct RouteRequest {
    /// Amount in Stellar USDC stroops (7 decimals). Must be a multiple of 10
    /// so it converts exactly to CCTP 6-decimal units; remainder is rejected.
    pub amount: i128,
    pub dest_domain: u32,
    /// Destination vault address, EVM address left-padded to 32 bytes.
    pub vault: BytesN<32>,
    pub nonce: u64,
    pub expiry: u64,
    /// 0 = Circle CCTP (settles USDC). 1/2 = in-router message-dispatch
    /// stubs that move no funds; live Axelar/LayerZero dispatch runs
    /// through the separate adapter contracts (see deployments.json).
    pub rail: u32,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Groth16Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct VerificationKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct OracleReading {
    pub source: Symbol,
    /// Price scaled by 1e7, 0 if unavailable.
    pub price: i128,
    pub timestamp: u64,
    pub fresh: bool,
    pub agrees: bool,
}

#[derive(Clone)]
#[contracttype]
pub struct AttestorSig {
    pub attestor_id: u32,
    pub public_key: BytesN<1952>,
    pub signature: BytesN<3309>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct QuorumResult {
    pub agree_count: u32,
    pub fresh_count: u32,
    pub readings: Vec<OracleReading>,
    /// USDC/USD peg gate: fresh in-band readings (Reflector + RedStone).
    pub peg_agree_count: u32,
    pub peg_readings: Vec<OracleReading>,
}

/// Signature domain binding shared by every router authorization:
/// domain || network_id (SHA-256 of the Stellar network passphrase, from
/// the ledger) || router contract address strkey. A signature made for
/// one network or one router instance can never verify on another, so
/// testnet signatures cannot replay on mainnet and a signature for a
/// sandbox router cannot move the production treasury.
fn bound_domain(env: &Env, domain: &[u8]) -> Bytes {
    let mut msg = Bytes::from_slice(env, domain);
    msg.extend_from_slice(&env.ledger().network_id().to_array());
    msg.append(&env.current_contract_address().to_string().to_bytes());
    msg
}

/// REPORT message: "SCRUB:REPORT:V2" || network_id 32B || router strkey ||
/// epoch u64BE || valuation i128BE || commitment 32B || attestor_id u32BE ||
/// min_ratio_bps u32BE || max_total_amount i128BE
pub fn report_message(env: &Env, report: &Report, attestor_id: u32) -> Bytes {
    let mut msg = bound_domain(env, b"SCRUB:REPORT:V2");
    msg.extend_from_slice(&report.epoch.to_be_bytes());
    msg.extend_from_slice(&report.valuation_price.to_be_bytes());
    msg.extend_from_slice(&report.commitment.to_array());
    msg.extend_from_slice(&attestor_id.to_be_bytes());
    msg.extend_from_slice(&report.min_ratio_bps.to_be_bytes());
    msg.extend_from_slice(&report.max_total_amount.to_be_bytes());
    msg
}

/// ROUTE message: "SCRUB:ROUTE:V2" || network_id 32B || router strkey ||
/// amount i128BE || dest_domain u32BE || vault 32B || nonce u64BE ||
/// expiry u64BE || attestation_id 32B || rail u32BE
pub fn route_message(env: &Env, req: &RouteRequest, attestation_id: &BytesN<32>) -> Bytes {
    let mut msg = bound_domain(env, b"SCRUB:ROUTE:V2");
    msg.extend_from_slice(&req.amount.to_be_bytes());
    msg.extend_from_slice(&req.dest_domain.to_be_bytes());
    msg.extend_from_slice(&req.vault.to_array());
    msg.extend_from_slice(&req.nonce.to_be_bytes());
    msg.extend_from_slice(&req.expiry.to_be_bytes());
    msg.extend_from_slice(&attestation_id.to_array());
    msg.extend_from_slice(&req.rail.to_be_bytes());
    msg
}

/// RECOVERY message: "SCRUB:RECOVERY:V2" || network_id 32B || router
/// strkey || proposal_id u64BE || recipient strkey ASCII || amount
/// i128BE || execute_after u64BE. The treasurer signs this only for the
/// exact proposal stored on-chain in this router on this network.
pub fn recovery_message(
    env: &Env,
    proposal_id: u64,
    recipient: &Address,
    amount: i128,
    execute_after: u64,
) -> Bytes {
    let mut msg = bound_domain(env, b"SCRUB:RECOVERY:V2");
    msg.extend_from_slice(&proposal_id.to_be_bytes());
    msg.append(&recipient.to_string().to_bytes());
    msg.extend_from_slice(&amount.to_be_bytes());
    msg.extend_from_slice(&execute_after.to_be_bytes());
    msg
}

/// Treasurer-rotation proof of possession, bound to this network and
/// router: "SCRUB:TREASURER:REGISTER:V2" || network_id || router strkey ||
/// new_treasurer_pk.
pub fn treasurer_possession_message(env: &Env, new_treasurer_pk: &BytesN<1952>) -> Bytes {
    let mut msg = bound_domain(env, b"SCRUB:TREASURER:REGISTER:V2");
    msg.extend_from_slice(&new_treasurer_pk.to_array());
    msg
}

pub fn verify_ml_dsa_65(
    env: &Env,
    public_key: &BytesN<1952>,
    message: &Bytes,
    signature: &BytesN<3309>,
) {
    // Empty FIPS 204 context, matching the CLI signer (noble default).
    // Traps on invalid signature by design (CAP-87).
    let ctx = Bytes::new(env);
    env.crypto()
        .ml_dsa_65_verify(public_key, message, signature, &ctx);
}

/// Groth16 verification over BN254 using Soroban host functions.
/// e(-A,B) * e(alpha,beta) * e(vk_x,gamma) * e(C,delta) == 1
pub fn verify_groth16(
    env: &Env,
    vk: &VerificationKey,
    proof: &Groth16Proof,
    public_signals: &Vec<BytesN<32>>,
) -> bool {
    if vk.ic.len() != public_signals.len() + 1 {
        return false;
    }
    // Reject points at infinity: an all-zero proof against an all-zero VK
    // would otherwise satisfy the pairing equation trivially.
    let zero64 = [0u8; 64];
    let zero128 = [0u8; 128];
    if proof.a.to_array() == zero64
        || proof.b.to_array() == zero128
        || proof.c.to_array() == zero64
        || vk.alpha.to_array() == zero64
        || vk.beta.to_array() == zero128
        || vk.gamma.to_array() == zero128
        || vk.delta.to_array() == zero128
        || vk.ic.iter().any(|ic| ic.to_array() == zero64)
    {
        return false;
    }
    let bn = env.crypto().bn254();
    if !bn.g1_is_on_curve(&Bn254G1Affine::from_bytes(proof.a.clone()))
        || !bn.g1_is_on_curve(&Bn254G1Affine::from_bytes(proof.c.clone()))
        || !bn.g1_is_on_curve(&Bn254G1Affine::from_bytes(vk.alpha.clone()))
        || vk
            .ic
            .iter()
            .any(|ic| !bn.g1_is_on_curve(&Bn254G1Affine::from_bytes(ic)))
    {
        return false;
    }
    // G2 points (proof.b, vk.beta/gamma/delta): soroban-sdk 30 exposes no
    // g2_is_on_curve / subgroup host function (only g1_is_on_curve and
    // pairing_check), so G2 on-curve/subgroup validation is whatever the
    // pairing_check host function enforces; infinity G2 points are
    // rejected above. This is a stated host limit, not a silent gap.
    let mut vk_x = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());
    for (i, signal) in public_signals.iter().enumerate() {
        let ic = Bn254G1Affine::from_bytes(vk.ic.get((i + 1) as u32).unwrap());
        let scalar = Bn254Fr::from_bytes(signal);
        let term = bn.g1_mul(&ic, &scalar);
        vk_x = bn.g1_add(&vk_x, &term);
    }
    let a = Bn254G1Affine::from_bytes(proof.a.clone());
    let neg_a = -a;
    let vp1: Vec<Bn254G1Affine> = vec![
        env,
        neg_a,
        Bn254G1Affine::from_bytes(vk.alpha.clone()),
        vk_x,
        Bn254G1Affine::from_bytes(proof.c.clone()),
    ];
    let vp2: Vec<Bn254G2Affine> = vec![
        env,
        Bn254G2Affine::from_bytes(proof.b.clone()),
        Bn254G2Affine::from_bytes(vk.beta.clone()),
        Bn254G2Affine::from_bytes(vk.gamma.clone()),
        Bn254G2Affine::from_bytes(vk.delta.clone()),
    ];
    bn.pairing_check(vp1, vp2)
}

// ---- External contract interfaces ----

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Sep40PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// SEP-40 oracle (Reflector implements this on testnet, decimals = 14).
#[contractclient(name = "Sep40Client")]
pub trait Sep40Oracle {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Sep40Asset) -> Option<Sep40PriceData>;
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct RedStonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

/// RedStone multi-feed adapter on Stellar testnet.
/// read_price_data(["BTC"]) -> price with 8 decimals, timestamps in ms.
#[contractclient(name = "RedStoneClient")]
pub trait RedStoneAdapter {
    fn read_price_data(env: Env, feed_ids: Vec<String>) -> Vec<RedStonePriceData>;
}

/// Chainlink Data Feeds proxy on Stellar: one proxy serves every feed,
/// selected by 32-byte data_id. latest_round(data_id, 18) returns the most
/// recent round at 18 decimals. Free to read on testnet; no subscription.
/// Verified live 18 Dec 2026: testnet proxy
/// CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4, BTC/USD
/// data_id 01a0b4d9200003320000...0, answer 45747.37 at 18 decimals.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ChainlinkRound {
    pub round_id: u64,
    pub answer: I256,
    pub timestamp: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ChainlinkProxyError {
    NoDataPresent = 1,
    InvalidDecimals = 2,
    RoundsToZero = 3,
    FeedFrozen = 4,
}

#[contractclient(name = "ChainlinkClient")]
pub trait ChainlinkDataFeeds {
    fn latest_round(
        env: Env,
        data_id: BytesN<32>,
        decimals: u32,
    ) -> Result<ChainlinkRound, ChainlinkProxyError>;
}

/// DIA oracle: read_oracle_value("BTC/USD") -> (price 8 decimals, timestamp).
/// Interface-only reader, not deployed; DIA testnet instance was
/// archived/unavailable when checked 18 Dec 2026, so DIA is not in the
/// live quorum.
#[contractclient(name = "DiaClient")]
pub trait DiaOracle {
    fn read_oracle_value(env: Env, key: String) -> (u128, u128);
}

/// Circle CCTP TokenMessengerMinter on Stellar (domain 27).
#[contractclient(name = "CctpClient")]
pub trait CctpMessenger {
    #[allow(clippy::too_many_arguments)]
    fn deposit_for_burn(
        env: Env,
        caller: Address,
        amount: i128,
        destination_domain: u32,
        mint_recipient: BytesN<32>,
        burn_token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        min_finality_threshold: u32,
    );
    #[allow(clippy::too_many_arguments)]
    fn deposit_for_burn_with_hook(
        env: Env,
        caller: Address,
        amount: i128,
        destination_domain: u32,
        mint_recipient: BytesN<32>,
        burn_token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        min_finality_threshold: u32,
        hook_data: Bytes,
    );
}

#[contractclient(name = "RegistryClient")]
pub trait AttestorRegistry {
    fn is_active(env: Env, attestor_id: u32, public_key: BytesN<1952>) -> bool;
}

#[contractclient(name = "QuorumClient")]
pub trait OracleQuorum {
    /// Returns (result, status): 0 = quorum passed, 1 = stale (fewer than 2
    /// fresh), 2 = quorum failed (fewer than 2 agree). Router maps status to
    /// distinct ScrubError codes.
    fn read_quorum(env: Env, valuation_price: i128) -> (QuorumResult, u32);
}
