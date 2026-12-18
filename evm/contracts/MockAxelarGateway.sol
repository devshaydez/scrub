// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Local test double for the Axelar gateway. MOCKED, tests only.
///         The real deployment validates against the live Axelar gateway
///         on Base Sepolia.
contract MockAxelarGateway {
    mapping(bytes32 => bool) public approved;

    function approve(bytes32 commandId) external {
        approved[commandId] = true;
    }

    function validateContractCall(bytes32 commandId, string calldata, string calldata, bytes32)
        external
        returns (bool)
    {
        if (!approved[commandId]) return false;
        approved[commandId] = false;
        return true;
    }
}
