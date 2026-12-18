// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal LayerZero V2 OApp receiver for Scrub (Base Sepolia).
/// @dev Implements the IOAppReceiver surface the EndpointV2 / executor call,
///      without depending on LayerZero's Solidity packages (this repo
///      compiles with plain solc-js). Only the registered peer on the
///      registered source EID (the Scrub adapter on Stellar testnet,
///      EID 40600, peer = its 32-byte contract-id payload) may deliver.
///      Records the last GUID / message so delivery is verifiable on-chain.
interface IEndpointV2 {
    function setDelegate(address delegate) external;
}

contract ScrubLayerZeroReceiver {
    struct Origin {
        uint32 srcEid;
        bytes32 sender;
        uint64 nonce;
    }

    address public immutable endpoint;
    address public immutable owner;
    mapping(uint32 => bytes32) public peers;

    uint256 public receivedCount;
    bytes32 public lastGuid;
    uint32 public lastSrcEid;
    bytes32 public lastSender;
    uint64 public lastNonce;
    bytes32 public lastMessageHash;

    event PeerSet(uint32 indexed eid, bytes32 peer);
    event MessageReceived(
        uint32 indexed srcEid,
        bytes32 sender,
        uint64 nonce,
        bytes32 guid
    );

    error OnlyOwner();
    error OnlyEndpoint();
    error UntrustedPeer(uint32 srcEid, bytes32 sender);

    constructor(address endpoint_) {
        endpoint = endpoint_;
        owner = msg.sender;
        // Register owner as endpoint delegate (same as OApp.sol) so the
        // owner can pin the receive library and DVN config for pathways
        // with no default on this endpoint (e.g. Stellar testnet 40600).
        IEndpointV2(endpoint_).setDelegate(msg.sender);
    }

    function setPeer(uint32 eid, bytes32 peer) external {
        if (msg.sender != owner) revert OnlyOwner();
        peers[eid] = peer;
        emit PeerSet(eid, peer);
    }

    /// @notice IOAppReceiver: whether a pathway may be initialized.
    function allowInitializePath(Origin calldata origin) external view returns (bool) {
        return peers[origin.srcEid] == origin.sender && origin.sender != bytes32(0);
    }

    /// @notice IOAppReceiver: OApp version (sender, receiver).
    function oAppVersion() external pure returns (uint64, uint64) {
        return (1, 2);
    }

    /// @notice IOAppReceiver: ordered-delivery nonce; 0 = unordered.
    function nextNonce(uint32, bytes32) external pure returns (uint64) {
        return 0;
    }

    /// @notice IOAppReceiver: called by EndpointV2 when the executor
    ///         delivers a verified message.
    function lzReceive(
        Origin calldata origin,
        bytes32 guid,
        bytes calldata message,
        address, // executor
        bytes calldata // extraData
    ) external payable {
        if (msg.sender != endpoint) revert OnlyEndpoint();
        if (peers[origin.srcEid] != origin.sender) {
            revert UntrustedPeer(origin.srcEid, origin.sender);
        }
        receivedCount += 1;
        lastGuid = guid;
        lastSrcEid = origin.srcEid;
        lastSender = origin.sender;
        lastNonce = origin.nonce;
        lastMessageHash = keccak256(message);
        emit MessageReceived(origin.srcEid, origin.sender, origin.nonce, guid);
    }
}
