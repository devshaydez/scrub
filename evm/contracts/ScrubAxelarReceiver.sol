// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Axelar gateway surface needed to validate an approved GMP call.
interface IAxelarGateway {
    function validateContractCall(
        bytes32 commandId,
        string calldata sourceChain,
        string calldata sourceAddress,
        bytes32 payloadHash
    ) external returns (bool);
}

/// @notice Axelar executable receiver for Scrub route messages (Base Sepolia).
/// @dev Implements the AxelarExecutable interface: the Axelar relayer calls
///      execute() after the destination gateway approves the message, and
///      this contract validates that approval with the gateway before
///      recording the route id carried in the payload. Only messages from
///      the registered source chain and source address (the Scrub Axelar
///      adapter on Stellar testnet) are accepted. No tokens move here;
///      CCTP moves the USDC, this records the Axelar-delivered route proof.
contract ScrubAxelarReceiver {
    address public immutable gateway;
    address public immutable owner;
    bytes32 public trustedSourceChainHash;
    bytes32 public trustedSourceAddressHash;

    uint256 public executedCount;
    bytes32 public lastCommandId;
    bytes32 public lastRouteId;
    bytes32 public lastPayloadHash;
    mapping(bytes32 => bool) public executedRoutes;

    event TrustedSourceSet(bytes32 sourceChainHash, bytes32 sourceAddressHash);
    event RouteExecuted(
        bytes32 indexed commandId,
        string sourceChain,
        string sourceAddress,
        bytes32 indexed routeId
    );

    error OnlyOwner();
    error UntrustedSource(string sourceChain, string sourceAddress);
    error NotApprovedByGateway(bytes32 commandId);
    error BadPayloadLength(uint256 length);

    constructor(address gateway_, bytes32 sourceChainHash_, bytes32 sourceAddressHash_) {
        gateway = gateway_;
        owner = msg.sender;
        trustedSourceChainHash = sourceChainHash_;
        trustedSourceAddressHash = sourceAddressHash_;
    }

    function setTrustedSource(bytes32 sourceChainHash_, bytes32 sourceAddressHash_)
        external
    {
        if (msg.sender != owner) revert OnlyOwner();
        trustedSourceChainHash = sourceChainHash_;
        trustedSourceAddressHash = sourceAddressHash_;
        emit TrustedSourceSet(sourceChainHash_, sourceAddressHash_);
    }

    /// @notice AxelarExecutable entry point, called by the Axelar relayer
    ///         once the gateway has approved the cross-chain message.
    function execute(
        bytes32 commandId,
        string calldata sourceChain,
        string calldata sourceAddress,
        bytes calldata payload
    ) external {
        if (
            keccak256(bytes(sourceChain)) != trustedSourceChainHash
                || keccak256(bytes(sourceAddress)) != trustedSourceAddressHash
        ) {
            revert UntrustedSource(sourceChain, sourceAddress);
        }
        if (payload.length != 32) revert BadPayloadLength(payload.length);
        bytes32 payloadHash = keccak256(payload);
        if (!IAxelarGateway(gateway).validateContractCall(
                commandId, sourceChain, sourceAddress, payloadHash
            )) {
            revert NotApprovedByGateway(commandId);
        }
        bytes32 routeId = bytes32(payload);
        executedCount += 1;
        lastCommandId = commandId;
        lastRouteId = routeId;
        lastPayloadHash = payloadHash;
        executedRoutes[routeId] = true;
        emit RouteExecuted(commandId, sourceChain, sourceAddress, routeId);
    }
}
