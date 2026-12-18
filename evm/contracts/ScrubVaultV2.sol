// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./ScrubVault.sol";
import "./IAavePool.sol";

/// @notice ERC20 surface with approve, for the asset and the aToken.
interface IERC20WithApprove {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @title ScrubVaultV2
/// @notice ScrubVault with REAL yield: idle USDC can be supplied to the
///         Aave v3 legacy market on Base Sepolia that lists Circle USDC
///         (Pool 0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b, aToken
///         aBasSepUSDC 0xf53B60F4006cab2b3C4688ce41fD5362427A2A66).
///         Aave's current official Base Sepolia market lists a faucet
///         test token, not Circle USDC, so CCTP-minted USDC cannot earn
///         there; this legacy market accepts the exact CCTP token.
///
/// @dev Everything from v1 carries over unchanged (commitment positions,
///      creditRoute, proof withdrawals, share accounting, pause). The
///      only differences, via the v1 strategy hooks:
///
///      - supplyToAave(amount) (owner): approves and supplies liquid
///        USDC to Aave; the vault holds the aTokens. aavePrincipal
///        tracks supplied principal.
///      - withdrawFromAave(amount) (owner): recalls USDC from Aave.
///      - totalAssets() = accountedAssets + accrued real yield, where
///        accrued yield = aToken balance above aavePrincipal. The
///        aToken balance grows with Aave's liquidity index, so this is
///        real protocol interest, not operator funding.
///      - Before any price-sensitive accounting change, accrued yield is
///        synced into accountedAssets (and aavePrincipal rebased to the
///        current aToken balance), so deposits, credits, redeems and
///        proof withdrawals all price the yield in exactly once.
///      - Payouts auto-recall the shortfall from Aave if the liquid
///        USDC balance cannot cover them, so supplying most of the
///        vault never blocks a withdrawal (subject to Aave liquidity).
///      - creditRoute's mint-landed check counts liquid USDC + aToken
///        balance as backing.
///      - accrueSimulatedYield is DISABLED in v2. Yield here is real
///        Aave interest or it is nothing; there is no simulated path.
///
///      Risks are the real ones: Aave market/liquidity risk on a legacy
///      testnet market, and the owner chooses how much to supply. The
///      owner cannot withdraw supplied funds to themselves through this
///      contract: withdrawFromAave only recalls into the vault, and
///      payouts still require shares or a position proof.
contract ScrubVaultV2 is ScrubVault {
    /// @notice Aave v3 Pool this vault supplies to.
    IAavePool public immutable pool;

    /// @notice aToken for the asset reserve, read from the pool's
    ///         reserve data at construction (cannot be spoofed by a
    ///         constructor argument).
    IERC20WithApprove public immutable aToken;

    /// @notice Principal currently supplied to Aave, in USDC base units,
    ///         rebased to the aToken balance whenever yield is synced.
    ///         Invariant between syncs: aToken.balanceOf(this) >=
    ///         aavePrincipal, the excess being unsynced real yield.
    uint256 public aavePrincipal;

    /// @notice Cumulative real Aave yield synced into accountedAssets.
    uint256 public totalRealYieldAccrued;

    event SuppliedToAave(uint256 amount, uint256 aTokenBalanceAfter);
    event WithdrawnFromAave(uint256 amountRequested, uint256 amountReceived, uint256 aTokenBalanceAfter);
    event RealYieldSynced(uint256 yieldAmount, uint256 newAccountedAssets);
    event StrategyLossWrittenDown(uint256 lossAmount, uint256 newAccountedAssets);

    error SimulatedYieldDisabledInV2();
    error ReserveNotListed();
    error InsufficientLiquidBalance(uint256 have, uint256 want);
    error AaveApproveFailed();

    /// @param asset_ USDC token (Base Sepolia Circle USDC
    ///        0x036CbD53842c5426634e7929541eC2318f3dCF7e).
    /// @param relayer_ Address allowed to credit routes.
    /// @param verifier_ Groth16 position verifier (existing deployment
    ///        can be reused; it is stateless).
    /// @param pool_ Aave v3 Pool. Construction reverts if the pool has
    ///        no reserve (no aToken) for asset_.
    constructor(address asset_, address relayer_, address verifier_, address pool_)
        ScrubVault(asset_, relayer_, verifier_)
    {
        if (pool_ == address(0)) revert ZeroAddress();
        pool = IAavePool(pool_);
        address aTokenAddress = pool.getReserveData(asset_).aTokenAddress;
        if (aTokenAddress == address(0)) revert ReserveNotListed();
        aToken = IERC20WithApprove(aTokenAddress);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    /// @notice Liquid USDC held directly by the vault.
    function liquidBalance() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    /// @notice aToken balance: supplied principal plus accrued interest.
    function aTokenBalance() public view returns (uint256) {
        return aToken.balanceOf(address(this));
    }

    /// @notice Real yield accrued in Aave but not yet synced into
    ///         accountedAssets (sync happens on the next accounting
    ///         change). Zero if the aToken balance is at/below principal.
    function unsyncedYield() public view returns (uint256) {
        uint256 bal = aTokenBalance();
        return bal > aavePrincipal ? bal - aavePrincipal : 0;
    }

    /// @notice Accounted assets plus unsynced real Aave yield.
    function totalAssets() public view override returns (uint256) {
        return accountedAssets + unsyncedYield();
    }

    /// @notice Current Aave supply rate for the asset reserve, in ray
    ///         (1e27 = 100% APR). Read live from the pool.
    function supplyRateRay() public view returns (uint256) {
        return pool.getReserveData(address(asset)).currentLiquidityRate;
    }

    // ------------------------------------------------------------------
    // Strategy: supply / recall (owner only, funds stay in the vault)
    // ------------------------------------------------------------------

    /// @notice Supply liquid USDC to Aave to earn real interest.
    ///         Owner only; blocked while paused. The aTokens are held
    ///         by this vault, so positions keep their claim on the
    ///         supplied funds plus interest via the share price.
    function supplyToAave(uint256 amount) external onlyOwner whenNotPaused nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _syncYield();
        uint256 liquid = liquidBalance();
        if (amount > liquid) revert InsufficientLiquidBalance(liquid, amount);

        if (!IERC20WithApprove(address(asset)).approve(address(pool), amount)) {
            revert AaveApproveFailed();
        }
        pool.supply(address(asset), amount, address(this), 0);
        aavePrincipal += amount;

        emit SuppliedToAave(amount, aTokenBalance());
    }

    /// @notice Recall USDC from Aave back to the vault's liquid balance.
    ///         Owner only; allowed while paused (de-risking). Pass
    ///         type(uint256).max to recall everything. Funds can only
    ///         come back into this vault, never to the owner directly.
    /// @return received Actual USDC amount paid by Aave.
    function withdrawFromAave(uint256 amount) external onlyOwner nonReentrant returns (uint256 received) {
        if (amount == 0) revert ZeroAmount();
        received = _withdrawFromAave(amount);
    }

    // ------------------------------------------------------------------
    // Simulated yield: disabled. Real yield only.
    // ------------------------------------------------------------------

    /// @notice Disabled in v2: yield is real Aave interest. This always
    ///         reverts so no simulated yield can enter v2 accounting.
    function accrueSimulatedYield(uint256) external pure override {
        revert SimulatedYieldDisabledInV2();
    }

    // ------------------------------------------------------------------
    // V1 strategy hooks
    // ------------------------------------------------------------------

    /// @dev Sync accrued Aave yield into accountedAssets before pricing.
    function _beforeAccountingChange() internal override {
        _syncYield();
    }

    /// @dev Supplied USDC still backs positions: count the aToken
    ///      balance (principal + interest) as backing for creditRoute.
    function _backingBalance() internal view override returns (uint256) {
        return liquidBalance() + aTokenBalance();
    }

    /// @dev Recall the payout shortfall from Aave if liquid USDC is short.
    function _ensureLiquidity(uint256 amount) internal override {
        uint256 liquid = liquidBalance();
        if (liquid < amount) {
            _withdrawFromAave(amount - liquid);
        }
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    /// @dev Move accrued yield (aToken balance above principal) into
    ///      accountedAssets and rebase principal to the aToken balance.
    ///      If the aToken balance ever fell below principal (bad debt /
    ///      rounding), write the loss down honestly instead of carrying
    ///      phantom assets.
    function _syncYield() internal {
        uint256 bal = aTokenBalance();
        if (bal > aavePrincipal) {
            uint256 yieldAmount = bal - aavePrincipal;
            accountedAssets += yieldAmount;
            totalRealYieldAccrued += yieldAmount;
            aavePrincipal = bal;
            emit RealYieldSynced(yieldAmount, accountedAssets);
        } else if (bal < aavePrincipal) {
            uint256 loss = aavePrincipal - bal;
            accountedAssets -= loss > accountedAssets ? accountedAssets : loss;
            aavePrincipal = bal;
            emit StrategyLossWrittenDown(loss, accountedAssets);
        }
    }

    function _withdrawFromAave(uint256 amount) internal returns (uint256 received) {
        _syncYield();
        received = pool.withdraw(address(asset), amount, address(this));
        // Principal falls by what actually came back (post-sync, the
        // aToken balance was principal, so received <= principal unless
        // amount was max and interest landed between sync and withdraw).
        aavePrincipal -= received > aavePrincipal ? aavePrincipal : received;
        emit WithdrawnFromAave(amount, received, aTokenBalance());
    }
}
