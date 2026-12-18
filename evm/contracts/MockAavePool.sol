// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./IAavePool.sol";

/// @notice Minimal ERC20 surface for the mock pool / aToken.
interface IMockERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title MockAToken — MOCKED, FOR LOCAL TESTS ONLY
/// @notice MOCKED aToken: scaled balances, balanceOf = scaled * pool
///         liquidity index / 1e27, mirroring real Aave aToken maths.
///         Only the mock pool can mint/burn. Never deploy as if real.
contract MockAToken {
    string public constant name = "Mock aToken (MOCKED, local tests only)";
    string public constant symbol = "maUSDC";
    uint8 public constant decimals = 6;

    MockAavePool public immutable pool;
    mapping(address => uint256) public scaledBalanceOf;

    constructor(address pool_) {
        pool = MockAavePool(pool_);
    }

    function balanceOf(address account) external view returns (uint256) {
        return (scaledBalanceOf[account] * pool.liquidityIndex()) / 1e27;
    }

    function mintScaled(address to, uint256 scaledAmount) external {
        require(msg.sender == address(pool), "MockAToken: only pool");
        scaledBalanceOf[to] += scaledAmount;
    }

    function burnScaled(address from, uint256 scaledAmount) external {
        require(msg.sender == address(pool), "MockAToken: only pool");
        require(scaledBalanceOf[from] >= scaledAmount, "MockAToken: scaled balance");
        scaledBalanceOf[from] -= scaledAmount;
    }
}

/// @title MockAavePool — MOCKED, FOR LOCAL TESTS ONLY
/// @notice MOCKED Aave v3 pool for ScrubVaultV2 unit tests: supply pulls
///         underlying in and mints scaled aTokens, withdraw burns them
///         and pays underlying out, and tests grow the liquidity index
///         to simulate interest. Interest paid out must be backed by
///         extra underlying minted to this pool by the test (labelled
///         mock funding). The real deployment supplies to the real
///         Aave legacy market on Base Sepolia; see ScrubVaultV2.
contract MockAavePool is IAavePool {
    address public immutable asset;
    MockAToken public immutable mockAToken;

    /// @notice Liquidity index in ray; starts at 1e27 (1.0).
    uint256 public liquidityIndex = 1e27;

    /// @notice Reported supply rate in ray (tests may set it).
    uint128 public currentLiquidityRate;

    constructor(address asset_) {
        asset = asset_;
        mockAToken = new MockAToken(address(this));
    }

    /// @notice MOCKED interest accrual: grow the index by `bps` basis
    ///         points (100 = +1%). Test must also fund this pool with
    ///         the underlying interest it will pay out.
    function growIndexBps(uint256 bps) external {
        liquidityIndex = (liquidityIndex * (10_000 + bps)) / 10_000;
    }

    function setLiquidityRate(uint128 rateRay) external {
        currentLiquidityRate = rateRay;
    }

    function supply(address asset_, uint256 amount, address onBehalfOf, uint16) external override {
        require(asset_ == asset, "MockAavePool: wrong asset");
        require(
            IMockERC20(asset).transferFrom(msg.sender, address(this), amount),
            "MockAavePool: transferFrom failed"
        );
        mockAToken.mintScaled(onBehalfOf, (amount * 1e27) / liquidityIndex);
    }

    function withdraw(address asset_, uint256 amount, address to) external override returns (uint256) {
        require(asset_ == asset, "MockAavePool: wrong asset");
        uint256 payout = amount;
        if (amount == type(uint256).max) {
            payout = mockAToken.balanceOf(msg.sender);
        }
        // Burn scaled amount, rounding up so the mock never leaves dust
        // aTokens behind after a full withdrawal.
        uint256 scaled = (payout * 1e27 + liquidityIndex - 1) / liquidityIndex;
        uint256 scaledHave = mockAToken.scaledBalanceOf(msg.sender);
        if (scaled > scaledHave) scaled = scaledHave;
        mockAToken.burnScaled(msg.sender, scaled);
        require(IMockERC20(asset).transfer(to, payout), "MockAavePool: transfer failed");
        return payout;
    }

    function getReserveData(address asset_) external view override returns (ReserveData memory data) {
        if (asset_ != asset) return data; // unlisted: zero aToken
        data.liquidityIndex = uint128(liquidityIndex);
        data.currentLiquidityRate = currentLiquidityRate;
        data.aTokenAddress = address(mockAToken);
    }
}
