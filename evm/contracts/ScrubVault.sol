// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./IPositionVerifier.sol";

/// @notice Minimal ERC20 surface the vault needs from the asset (USDC).
interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title ScrubVault
/// @notice Destination vault on Base Sepolia for Scrub routes.
///
/// @dev How funds arrive: the Stellar-side router burns USDC via Circle CCTP
///      (Stellar domain 27) with this vault as mintRecipient, so the mint on
///      Base Sepolia (CCTP domain 6) lands directly in this contract's USDC
///      balance. A relayer that observes the mint then calls creditRoute()
///      to record the commitment-based position and mint vault shares for it.
///      The mint and the credit are separate steps because CCTP delivers
///      bare USDC with no position metadata; see evm/README.md for the
///      trust assumption this creates.
///
///      Positions are commitment-based: the vault records
///      commitment -> {principal, shares, active} and holds the shares
///      itself. No depositor address is recorded for a routed position.
///      What is hidden is which depositor owns which position; total
///      assets, total shares, amounts, commitments, nullifiers and tx
///      hashes are visible on-chain.
///
///      Yield is SIMULATED. There is no yield strategy. Simulated yield is
///      funded by the owner/relayer transferring USDC in via
///      accrueSimulatedYield(), which raises the share price. It must be
///      labelled simulated everywhere it is presented.
///
///      Share accounting is ERC20-like and implemented here directly (no
///      OpenZeppelin dependency). Shares have 6 decimals, matching USDC.
///      Routed-position shares are minted to the vault itself; plain
///      (direct, fully visible) deposits mint shares to the depositor.
///
///      First-deposit inflation protection: virtual shares/assets offset.
///      Conversions use (totalShares + VIRTUAL_SHARES) and
///      (totalAssets + VIRTUAL_ASSETS) with both offsets equal to 1e6
///      (1 USDC / 1 share worth), so the first deposit prices 1:1 and a
///      donate-and-dilute attack is absorbed by the virtual position
///      instead of rounding a later depositor to zero shares. On top of
///      that, totalAssets() is accounted assets, not the raw USDC balance,
///      so an unsolicited USDC transfer to the vault does not move the
///      share price at all. Deposits that would mint zero shares revert.
contract ScrubVault {
    // ------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------

    /// @notice Virtual offset for first-deposit inflation protection.
    uint256 public constant VIRTUAL_SHARES = 1e6;
    uint256 public constant VIRTUAL_ASSETS = 1e6;

    /// @notice BN254 scalar field prime. Commitments and nullifiers are
    ///         circuit field elements, so they must be below this value.
    uint256 public constant BN254_FIELD_PRIME =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    // ERC20-like share token metadata. Shares are claims on vault assets,
    // not a separate tradable product; transfer is supported for plain
    // holders, routed-position shares sit in the vault's own balance.
    string public constant name = "Scrub Vault Share";
    string public constant symbol = "pgSHARE";
    uint8 public constant decimals = 6;

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    /// @notice The asset token (USDC on Base Sepolia).
    IERC20Minimal public immutable asset;

    address public owner;
    address public relayer;

    /// @notice Groth16 position verifier. May be address(0) before the
    ///         circuits piece delivers the real snarkjs verifier; while it
    ///         is zero, withdrawWithProof reverts.
    IPositionVerifier public verifier;

    bool public paused;

    /// @notice Accounted assets: credited route principal + plain deposits
    ///         + funded simulated yield - withdrawals. Invariant:
    ///         asset.balanceOf(address(this)) >= accountedAssets, because
    ///         every accounting increase is backed by USDC already in (or
    ///         transferred into) the vault. USDC that arrived but is not
    ///         yet credited (a CCTP mint awaiting creditRoute) sits in the
    ///         balance above accountedAssets and does not affect price.
    uint256 public accountedAssets;

    /// @notice Cumulative simulated yield funded into the vault. Simulated:
    ///         operator-funded, not strategy returns.
    uint256 public totalSimulatedYieldAccrued;

    uint256 public totalShares;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    struct Position {
        uint256 principal; // USDC base units credited for this commitment
        uint256 shares; // vault shares held by the vault for this position
        bool active; // false after withdrawal
        bool exists; // commitments can never be reused
    }

    /// @notice commitment -> position. The commitment is the only key;
    ///         no depositor address is stored.
    mapping(bytes32 => Position) public positions;

    /// @notice routeId -> already credited (idempotency guard).
    mapping(bytes32 => bool) public creditedRoutes;

    /// @notice nullifier -> already used (double-withdrawal guard).
    mapping(bytes32 => bool) public usedNullifiers;

    uint256 private _reentrancyLock = 1;

    // ------------------------------------------------------------------
    // Events (every state change emits one)
    // ------------------------------------------------------------------

    event RouteCredited(
        bytes32 indexed routeId,
        bytes32 indexed commitment,
        uint256 amount,
        uint256 sharesMinted
    );
    event PositionRecorded(bytes32 indexed commitment, uint256 principal, uint256 shares);
    event PlainDeposit(address indexed depositor, uint256 amount, uint256 sharesMinted);
    event PlainRedeem(address indexed holder, address indexed recipient, uint256 sharesBurned, uint256 assetsPaid);
    event Withdrawn(
        bytes32 indexed commitment,
        bytes32 indexed nullifier,
        address indexed recipient,
        uint256 sharesBurned,
        uint256 assetsPaid,
        uint256 principal
    );
    event NullifierUsed(bytes32 indexed nullifier, bytes32 indexed commitment);
    /// @notice Simulated yield only: operator-funded USDC, not strategy returns.
    event SimulatedYieldAccrued(address indexed funder, uint256 amount, uint256 newSharePrice);
    event Paused(address indexed by);
    event Unpaused(address indexed by);
    event RelayerSet(address indexed oldRelayer, address indexed newRelayer);
    event VerifierSet(address indexed oldVerifier, address indexed newVerifier);
    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------

    error NotOwner();
    error NotRelayer();
    error NotOwnerOrRelayer();
    error VaultPaused();
    error ZeroAddress();
    error ZeroAmount();
    error ZeroShares();
    error RouteAlreadyCredited(bytes32 routeId);
    error CommitmentAlreadyExists(bytes32 commitment);
    error CommitmentNotFieldElement();
    error NullifierNotFieldElement();
    error MintNotLanded(uint256 vaultBalance, uint256 requiredBalance);
    error VerifierNotSet();
    error InvalidProof();
    error BadPublicSignalsLength(uint256 length);
    error PositionNotActive(bytes32 commitment);
    error AmountMismatch(uint256 signalAmount, uint256 positionPrincipal);
    error RecipientMismatch();
    error NullifierAlreadyUsed(bytes32 nullifier);
    error InsufficientShares(uint256 have, uint256 want);
    error InsufficientAllowance();
    error AssetTransferFailed();
    error Reentrant();

    // ------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRelayer() {
        if (msg.sender != relayer) revert NotRelayer();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert VaultPaused();
        _;
    }

    modifier nonReentrant() {
        if (_reentrancyLock != 1) revert Reentrant();
        _reentrancyLock = 2;
        _;
        _reentrancyLock = 1;
    }

    // ------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------

    /// @param asset_ USDC token address (Base Sepolia:
    ///        0x036CbD53842c5426634e7929541eC2318f3dCF7e).
    /// @param relayer_ Address allowed to credit routes (and fund simulated
    ///        yield). Must be non-zero.
    /// @param verifier_ Groth16 position verifier, or address(0) until the
    ///        real snarkjs verifier is deployed (withdrawals disabled).
    constructor(address asset_, address relayer_, address verifier_) {
        if (asset_ == address(0) || relayer_ == address(0)) revert ZeroAddress();
        asset = IERC20Minimal(asset_);
        owner = msg.sender;
        relayer = relayer_;
        verifier = IPositionVerifier(verifier_);
        emit RelayerSet(address(0), relayer_);
        emit VerifierSet(address(0), verifier_);
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // ------------------------------------------------------------------
    // Views: accounting
    // ------------------------------------------------------------------

    /// @notice Total accounted assets in USDC base units. Backed by the
    ///         vault's USDC balance (balance >= totalAssets always);
    ///         uncredited CCTP mints and unsolicited transfers above this
    ///         figure do not count until credited.
    /// @dev Virtual: ScrubVaultV2 overrides this to add real Aave yield
    ///      accrued on supplied assets (aToken balance above supplied
    ///      principal). In this v1 contract totalAssets == accountedAssets.
    function totalAssets() public view virtual returns (uint256) {
        return accountedAssets;
    }

    /// @notice Assets per share, scaled by 1e18. Starts at 1e18 (1:1) and
    ///         rises when simulated yield is funded in.
    function sharePrice() public view returns (uint256) {
        return ((totalAssets() + VIRTUAL_ASSETS) * 1e18) / (totalShares + VIRTUAL_SHARES);
    }

    /// @notice Shares minted for a deposit of `assets` at the current price.
    function convertToShares(uint256 assets) public view returns (uint256) {
        return (assets * (totalShares + VIRTUAL_SHARES)) / (totalAssets() + VIRTUAL_ASSETS);
    }

    /// @notice Assets paid for burning `shares` at the current price.
    function convertToAssets(uint256 shares) public view returns (uint256) {
        return (shares * (totalAssets() + VIRTUAL_ASSETS)) / (totalShares + VIRTUAL_SHARES);
    }

    // ------------------------------------------------------------------
    // Strategy hooks (no-ops in v1; ScrubVaultV2 wires real Aave yield)
    // ------------------------------------------------------------------

    /// @dev Called before any share-price-sensitive accounting change.
    ///      V1: no strategy, nothing to sync. V2: syncs accrued Aave
    ///      yield into accountedAssets so conversions price it in.
    function _beforeAccountingChange() internal virtual {}

    /// @dev Assets backing accountedAssets, for the creditRoute
    ///      mint-landed check. V1: the vault's USDC balance. V2: liquid
    ///      USDC plus the aToken balance (supplied USDC still backs the
    ///      position, it is just earning in Aave).
    function _backingBalance() internal view virtual returns (uint256) {
        return asset.balanceOf(address(this));
    }

    /// @dev Called before paying `amount` USDC out, to make sure enough
    ///      USDC is liquid. V1: all assets are liquid, no-op. V2: recalls
    ///      the shortfall from Aave.
    function _ensureLiquidity(uint256 amount) internal virtual {}

    // ------------------------------------------------------------------
    // Routed positions (CCTP mint -> relayer credit)
    // ------------------------------------------------------------------

    /// @notice Credit a routed deposit whose CCTP mint has already landed in
    ///         this vault's USDC balance. Records the commitment-based
    ///         position and mints its shares to the vault itself (not to a
    ///         named depositor).
    /// @dev Relayer only. Idempotent per routeId: a second call with the
    ///      same routeId reverts, so a relayer retry cannot double-credit.
    ///      `amount` must be the amount actually minted to the vault (CCTP
    ///      fees, if any, are deducted before mint), and the vault balance
    ///      must cover accountedAssets + amount, proving the mint landed.
    ///      Trust assumption: the relayer is trusted to credit the right
    ///      commitment/amount for a mint it observed; the contract checks
    ///      the funds are present and each route/commitment is used once,
    ///      but cannot itself verify which Stellar burn a mint came from.
    function creditRoute(bytes32 routeId, uint256 amount, bytes32 commitment)
        external
        onlyRelayer
        whenNotPaused
        nonReentrant
        returns (uint256 sharesMinted)
    {
        if (amount == 0) revert ZeroAmount();
        if (creditedRoutes[routeId]) revert RouteAlreadyCredited(routeId);
        if (positions[commitment].exists) revert CommitmentAlreadyExists(commitment);
        if (uint256(commitment) == 0 || uint256(commitment) >= BN254_FIELD_PRIME) {
            revert CommitmentNotFieldElement();
        }
        _beforeAccountingChange();
        uint256 vaultBalance = _backingBalance();
        uint256 requiredBalance = accountedAssets + amount;
        if (vaultBalance < requiredBalance) revert MintNotLanded(vaultBalance, requiredBalance);

        sharesMinted = convertToShares(amount);
        if (sharesMinted == 0) revert ZeroShares();

        creditedRoutes[routeId] = true;
        positions[commitment] = Position({
            principal: amount,
            shares: sharesMinted,
            active: true,
            exists: true
        });
        accountedAssets += amount;
        _mintShares(address(this), sharesMinted);

        emit PositionRecorded(commitment, amount, sharesMinted);
        emit RouteCredited(routeId, commitment, amount, sharesMinted);
    }

    // ------------------------------------------------------------------
    // Plain deposits (direct, visible; mainly for local tests / seeding)
    // ------------------------------------------------------------------

    /// @notice Deposit USDC directly via transferFrom and receive shares.
    ///         This is a plain, fully visible deposit: the depositor
    ///         address and amount are on-chain. It exists for local tests
    ///         and seeding; routed positions use creditRoute instead.
    function depositPlain(uint256 amount)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 sharesMinted)
    {
        if (amount == 0) revert ZeroAmount();
        _beforeAccountingChange();
        sharesMinted = convertToShares(amount);
        if (sharesMinted == 0) revert ZeroShares();

        if (!asset.transferFrom(msg.sender, address(this), amount)) revert AssetTransferFailed();
        accountedAssets += amount;
        _mintShares(msg.sender, sharesMinted);

        emit PlainDeposit(msg.sender, amount, sharesMinted);
    }

    /// @notice Redeem plain-deposit shares for USDC at the current price.
    ///         Only the caller's own share balance can be burned; routed
    ///         position shares are held by the vault and can only exit via
    ///         withdrawWithProof.
    function redeemPlain(uint256 shares, address recipient)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 assetsPaid)
    {
        if (shares == 0) revert ZeroAmount();
        if (recipient == address(0)) revert ZeroAddress();
        if (balanceOf[msg.sender] < shares) revert InsufficientShares(balanceOf[msg.sender], shares);

        _beforeAccountingChange();
        assetsPaid = convertToAssets(shares);
        if (assetsPaid == 0) revert ZeroAmount();

        accountedAssets -= assetsPaid;
        _burnShares(msg.sender, shares);
        _ensureLiquidity(assetsPaid);
        if (!asset.transfer(recipient, assetsPaid)) revert AssetTransferFailed();

        emit PlainRedeem(msg.sender, recipient, shares, assetsPaid);
    }

    // ------------------------------------------------------------------
    // Withdrawal with position proof
    // ------------------------------------------------------------------

    /// @notice Withdraw a routed position by proving ownership of its
    ///         commitment. Burns the position's shares and pays their
    ///         current asset value (principal plus any simulated yield
    ///         accrued while held) to `recipient`.
    /// @dev ASSUMED PUBLIC SIGNAL ORDER (to confirm with the circuits piece):
    ///        publicSignals = [commitment, nullifier, amount, recipientField]
    ///      where amount is the position principal in USDC base units (the
    ///      amount the depositor committed to on the Stellar side, before
    ///      the vault share price at credit time was known) and
    ///      recipientField = uint256(uint160(recipient)). The payout is
    ///      convertToAssets(position.shares), not `amount`, so simulated
    ///      yield accrued during the holding period is paid out too and a
    ///      price move between proof generation and submission cannot make
    ///      a valid proof unusable. If the circuits piece instead defines
    ///      amount as the payout, the AmountMismatch check below is the one
    ///      line to change; the rest of the flow is unaffected.
    ///
    ///      The nullifier can be used once ever; the position is
    ///      deactivated before any transfer (checks-effects-interactions).
    function withdrawWithProof(
        uint[2] memory a,
        uint[2][2] memory b,
        uint[2] memory c,
        uint[] memory publicSignals,
        address recipient
    ) external whenNotPaused nonReentrant returns (uint256 assetsPaid) {
        if (address(verifier) == address(0)) revert VerifierNotSet();
        if (recipient == address(0)) revert ZeroAddress();
        if (publicSignals.length != 4) revert BadPublicSignalsLength(publicSignals.length);

        bytes32 commitment = bytes32(publicSignals[0]);
        bytes32 nullifier = bytes32(publicSignals[1]);
        uint256 signalAmount = publicSignals[2];
        uint256 recipientField = publicSignals[3];

        if (uint256(nullifier) == 0 || uint256(nullifier) >= BN254_FIELD_PRIME) {
            revert NullifierNotFieldElement();
        }
        if (usedNullifiers[nullifier]) revert NullifierAlreadyUsed(nullifier);
        if (recipientField != uint256(uint160(recipient))) revert RecipientMismatch();

        Position storage position = positions[commitment];
        if (!position.exists || !position.active) revert PositionNotActive(commitment);
        if (signalAmount != position.principal) {
            revert AmountMismatch(signalAmount, position.principal);
        }

        uint[4] memory signals4 = [publicSignals[0], publicSignals[1], publicSignals[2], publicSignals[3]];
        if (!verifier.verifyProof(a, b, c, signals4)) revert InvalidProof();

        _beforeAccountingChange();
        uint256 sharesBurned = position.shares;
        uint256 principal = position.principal;
        assetsPaid = convertToAssets(sharesBurned);

        // Effects before interaction.
        usedNullifiers[nullifier] = true;
        position.active = false;
        position.shares = 0;
        accountedAssets -= assetsPaid;
        _burnShares(address(this), sharesBurned);

        emit NullifierUsed(nullifier, commitment);

        _ensureLiquidity(assetsPaid);
        if (!asset.transfer(recipient, assetsPaid)) revert AssetTransferFailed();

        emit Withdrawn(commitment, nullifier, recipient, sharesBurned, assetsPaid, principal);
    }

    // ------------------------------------------------------------------
    // Simulated yield
    // ------------------------------------------------------------------

    /// @notice Fund SIMULATED yield into the vault. Owner or relayer only.
    /// @dev Simulated: there is no yield strategy. The caller transfers
    ///      `amount` USDC in (approve first); no new shares are minted, so
    ///      the share price rises for all positions. The payout on
    ///      withdrawal therefore includes this operator-funded amount.
    ///      Allowed while paused so the operator can still fund the vault
    ///      during an incident pause; deposits/withdrawals stay blocked.
    function accrueSimulatedYield(uint256 amount) external virtual nonReentrant {
        if (msg.sender != owner && msg.sender != relayer) revert NotOwnerOrRelayer();
        if (amount == 0) revert ZeroAmount();
        _beforeAccountingChange();

        if (!asset.transferFrom(msg.sender, address(this), amount)) revert AssetTransferFailed();
        accountedAssets += amount;
        totalSimulatedYieldAccrued += amount;

        emit SimulatedYieldAccrued(msg.sender, amount, sharePrice());
    }

    // ------------------------------------------------------------------
    // Admin: circuit breaker and roles
    // ------------------------------------------------------------------

    /// @notice Pause creditRoute, depositPlain, redeemPlain and
    ///         withdrawWithProof. Owner only (circuit breaker).
    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setRelayer(address newRelayer) external onlyOwner {
        if (newRelayer == address(0)) revert ZeroAddress();
        emit RelayerSet(relayer, newRelayer);
        relayer = newRelayer;
    }

    /// @notice Point the vault at the real snarkjs position verifier once
    ///         the circuits piece deploys it. Setting address(0) disables
    ///         proof withdrawals.
    function setVerifier(address newVerifier) external onlyOwner {
        emit VerifierSet(address(verifier), newVerifier);
        verifier = IPositionVerifier(newVerifier);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // ------------------------------------------------------------------
    // ERC20-like share token (own implementation)
    // ------------------------------------------------------------------

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transferShares(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed < amount) revert InsufficientAllowance();
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        _transferShares(from, to, amount);
        return true;
    }

    function _transferShares(address from, address to, uint256 amount) internal {
        if (to == address(0)) revert ZeroAddress();
        if (balanceOf[from] < amount) revert InsufficientShares(balanceOf[from], amount);
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }

    function _mintShares(address to, uint256 amount) internal {
        totalShares += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function _burnShares(address from, uint256 amount) internal {
        if (balanceOf[from] < amount) revert InsufficientShares(balanceOf[from], amount);
        totalShares -= amount;
        balanceOf[from] -= amount;
        emit Transfer(from, address(0), amount);
    }
}
