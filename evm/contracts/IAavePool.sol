// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IAavePool
/// @notice Minimal Aave v3 Pool surface ScrubVaultV2 needs: supply,
///         withdraw, and reserve data (aToken address + supply rate).
///         Struct layout matches Aave v3 DataTypes.ReserveData exactly,
///         so getReserveData decodes against the real pool.
/// @dev Base Sepolia legacy market (the one listing Circle USDC
///      0x036CbD53842c5426634e7929541eC2318f3dCF7e):
///      Pool 0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b,
///      aBasSepUSDC 0xf53B60F4006cab2b3C4688ce41fD5362427A2A66.
///      Aave's current official Base Sepolia market lists a faucet test
///      token instead of Circle USDC, so it cannot take CCTP-minted USDC;
///      this legacy market can, and is verified live in deployments.json.
interface IAavePool {
    struct ReserveConfigurationMap {
        uint256 data;
    }

    struct ReserveData {
        ReserveConfigurationMap configuration;
        uint128 liquidityIndex;
        uint128 currentLiquidityRate;
        uint128 variableBorrowIndex;
        uint128 currentVariableBorrowRate;
        uint128 currentStableBorrowRate;
        uint40 lastUpdateTimestamp;
        uint16 id;
        address aTokenAddress;
        address stableDebtTokenAddress;
        address variableDebtTokenAddress;
        address interestRateStrategyAddress;
        uint128 accruedToTreasury;
        uint128 unbacked;
        uint128 isolationModeTotalDebt;
    }

    /// @notice Supply `amount` of `asset` to the reserve; aTokens are
    ///         minted to `onBehalfOf` and accrue interest via the
    ///         reserve liquidity index. Caller must approve the pool.
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;

    /// @notice Withdraw `amount` of `asset` (type(uint256).max = all),
    ///         burning the caller's aTokens. Returns the amount paid.
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);

    function getReserveData(address asset) external view returns (ReserveData memory);
}
