#![no_std]
//! TEST ONLY peg reader. Clearly labeled: this is not a live oracle. It
//! implements the SEP-40 lastprice shape the quorum reads from Reflector,
//! returning a configurable USDC price (0.95 in the depeg evidence run) and
//! a configurable BTC price, so the PegBroken gate can be proven on-chain
//! with a real route transaction. Never wired into the production quorum.
use scrub_common::{Sep40Asset, Sep40PriceData};
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

#[contracttype]
enum DataKey {
    Admin,
    BtcPrice,
    UsdcPrice,
}

#[contract]
pub struct TestPegReader;

#[contractimpl]
impl TestPegReader {
    pub fn __constructor(env: Env, admin: Address, btc_price: i128, usdc_price: i128) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::BtcPrice, &btc_price);
        env.storage()
            .instance()
            .set(&DataKey::UsdcPrice, &usdc_price);
    }

    pub fn set_prices(env: Env, btc_price: i128, usdc_price: i128) {
        env.storage().instance().extend_ttl(100_000, 535_679);
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&DataKey::BtcPrice, &btc_price);
        env.storage()
            .instance()
            .set(&DataKey::UsdcPrice, &usdc_price);
    }

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn lastprice(env: Env, asset: Sep40Asset) -> Option<Sep40PriceData> {
        let is_usdc =
            matches!(asset, Sep40Asset::Other(ref sym) if *sym == Symbol::new(&env, "USDC"));
        let price: i128 = env
            .storage()
            .instance()
            .get(if is_usdc {
                &DataKey::UsdcPrice
            } else {
                &DataKey::BtcPrice
            })
            .unwrap();
        Some(Sep40PriceData {
            price,
            timestamp: env.ledger().timestamp(),
        })
    }
}
