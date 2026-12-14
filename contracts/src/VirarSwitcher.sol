// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {VirarVault} from "./VirarVault.sol";

/// @notice Receives the USDC of exactly one queued switch. The vault credits a settled redemption to
/// `claimable[receiver]`, and only this address can claim it, so one receiver per switch keeps every payout separate
/// no matter who calls `settle` or how many switches one `settle` covers. Deployed as a minimal clone on first use.
contract VirarSwitchReceiver {
    using SafeERC20 for IERC20;

    address public immutable switcher;
    VirarVault public immutable vault;
    IERC20 public immutable usdc;

    error OnlySwitcher();

    constructor(VirarVault vault_) {
        switcher = msg.sender;
        vault = vault_;
        usdc = vault_.usdc();
    }

    /// @notice Claims everything the vault holds for this receiver and sends it to the switcher.
    function collect() external returns (uint256 amount) {
        if (msg.sender != switcher) revert OnlySwitcher();
        amount = vault.claimable(address(this));
        if (amount > 0) vault.claim();
        uint256 bal = usdc.balanceOf(address(this));
        if (bal > 0) usdc.safeTransfer(switcher, bal);
        return bal;
    }
}

/// @notice Moves a position from one Virar index to another without the user touching USDC.
/// Instant: redeem and deposit in one transaction while both indexes are open for instant trades (pays the vault's
/// exit fee and any off-hours fee). Queued: a free redemption through the vault queue; once it settles, anyone (the
/// keeper in practice) calls `process`, which queues a free deposit into the target index with the user as receiver.
/// The owner can only pause new switches. No function lets the owner or anyone else move user funds anywhere but to
/// the user or into the vault for the user.
contract VirarSwitcher is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status { None, Pending, Deposited, Refunded }

    struct Switch {
        address user;
        uint64 fromId;
        uint64 toId;
        uint64 queueIndex; // index in the vault's queue of `fromId`
        Status status;
        uint128 shares; // from-shares redeemed
        uint128 usdc; // USDC received at settlement (0 until processed)
    }

    VirarVault public immutable vault;
    IERC20 public immutable usdc;
    address public immutable receiverImpl;

    Switch[] internal _switches;
    mapping(address => uint256[]) internal _byUser;

    event SwitchedInstant(address indexed user, uint256 indexed fromId, uint256 indexed toId, uint256 shares, uint256 usdc, uint256 newShares);
    event SwitchQueued(uint256 indexed switchId, address indexed user, uint256 fromId, uint256 toId, uint256 shares, uint256 queueIndex);
    event SwitchDeposited(uint256 indexed switchId, address indexed user, uint256 usdc, uint256 depositIndex);
    event SwitchRefunded(uint256 indexed switchId, address indexed user, uint256 usdc);

    error SameIndex();
    error NotOpen(uint256 id);
    error NotInstant(uint256 id);
    error ZeroAmount();
    error Slippage(uint256 out, uint256 min);
    error NotPending(uint256 switchId);
    error NotSettled(uint256 switchId);

    constructor(address owner_, VirarVault vault_) Ownable(owner_) {
        vault = vault_;
        usdc = vault_.usdc();
        receiverImpl = address(new VirarSwitchReceiver(vault_));
    }

    // ------------------------------------------------------------------ owner

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------ switches

    /// @notice Redeems `shares` of `fromId` and deposits the USDC into `toId` for the caller in one transaction.
    /// Needs an ERC-20 approval of the from-shares to this contract.
    function switchInstant(uint256 fromId, uint256 toId, uint256 shares, uint256 minUsdcOut)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 usdcOut, uint256 newShares)
    {
        _checkPair(fromId, toId, shares);
        (bool openFrom,) = vault.instantStatus(fromId);
        if (!openFrom) revert NotInstant(fromId);
        (bool openTo,) = vault.instantStatus(toId);
        if (!openTo) revert NotInstant(toId);
        IERC20(address(vault.share(fromId))).safeTransferFrom(msg.sender, address(this), shares);
        usdcOut = vault.redeem(fromId, shares, address(this));
        if (usdcOut < minUsdcOut) revert Slippage(usdcOut, minUsdcOut);
        usdc.forceApprove(address(vault), usdcOut);
        newShares = vault.deposit(toId, usdcOut, msg.sender);
        emit SwitchedInstant(msg.sender, fromId, toId, shares, usdcOut, newShares);
    }

    /// @notice Queues a free redemption of `shares` of `fromId`; `process` later deposits the USDC into `toId` for
    /// the caller. Needs an ERC-20 approval of the from-shares to this contract.
    function switchQueued(uint256 fromId, uint256 toId, uint256 shares)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 switchId)
    {
        _checkPair(fromId, toId, shares);
        IERC20(address(vault.share(fromId))).safeTransferFrom(msg.sender, address(this), shares);
        switchId = _switches.length;
        uint256 qi = vault.requestRedeem(fromId, shares, receiverOf(switchId));
        _switches.push(Switch(msg.sender, uint64(fromId), uint64(toId), uint64(qi), Status.Pending, uint128(shares), 0));
        _byUser[msg.sender].push(switchId);
        emit SwitchQueued(switchId, msg.sender, fromId, toId, shares, qi);
    }

    /// @notice Finishes a queued switch. Anyone can call; the USDC only ever goes to the vault for the user or to the
    /// user. Settles the from-queue up to this request first if it is still pending (reverts if it cannot settle yet).
    /// If the target index is paused, closed or full, the USDC is sent to the user instead.
    function process(uint256 switchId) external nonReentrant returns (uint256 amount) {
        Switch storage s = _switches[switchId];
        if (s.status != Status.Pending) revert NotPending(switchId);
        uint256 head = vault.queueHead(s.fromId);
        if (head <= s.queueIndex) {
            vault.settle(s.fromId, s.queueIndex - head + 1);
            if (vault.queueHead(s.fromId) <= s.queueIndex) revert NotSettled(switchId);
        }
        address r = receiverOf(switchId);
        if (r.code.length == 0) Clones.cloneDeterministic(receiverImpl, bytes32(switchId));
        amount = VirarSwitchReceiver(r).collect();
        s.usdc = uint128(amount);
        address user = s.user;
        if (amount == 0) {
            s.status = Status.Refunded;
            emit SwitchRefunded(switchId, user, 0);
            return 0;
        }
        if (_hasRoom(s.toId, amount)) {
            usdc.forceApprove(address(vault), amount);
            try vault.requestDeposit(s.toId, amount, user) returns (uint256 di) {
                s.status = Status.Deposited;
                emit SwitchDeposited(switchId, user, amount, di);
                return amount;
            } catch {
                usdc.forceApprove(address(vault), 0);
            }
        }
        s.status = Status.Refunded;
        usdc.safeTransfer(user, amount);
        emit SwitchRefunded(switchId, user, amount);
    }

    // ------------------------------------------------------------------ views

    /// @notice The address the vault pays a queued switch's redemption to (a clone, deployed by `process`).
    function receiverOf(uint256 switchId) public view returns (address) {
        return Clones.predictDeterministicAddress(receiverImpl, bytes32(switchId), address(this));
    }

    function switchCount() external view returns (uint256) {
        return _switches.length;
    }

    function getSwitch(uint256 switchId) external view returns (Switch memory) {
        return _switches[switchId];
    }

    function switchesOf(address user) external view returns (uint256[] memory) {
        return _byUser[user];
    }

    /// @notice True when the switch's redemption has settled or is next in its queue, so `process` can run.
    function ready(uint256 switchId) external view returns (bool) {
        Switch storage s = _switches[switchId];
        return s.status == Status.Pending && vault.queueHead(s.fromId) >= s.queueIndex;
    }

    // ------------------------------------------------------------------ internal

    function _checkPair(uint256 fromId, uint256 toId, uint256 shares) internal view {
        if (shares == 0) revert ZeroAmount();
        if (fromId == toId) revert SameIndex();
        if (address(vault.share(fromId)) == address(0)) revert NotOpen(fromId);
        if (address(vault.share(toId)) == address(0)) revert NotOpen(toId);
    }

    /// @dev Cap check as the vault applies it at settlement; if a price read fails, let the vault decide.
    function _hasRoom(uint256 id, uint256 amount) internal view returns (bool) {
        if (address(vault.share(id)) == address(0) || vault.paused()) return false;
        uint256 add = amount * 1e12;
        try vault.nav(id) returns (uint256 n) {
            if (n + add > vault.tvlCap(id)) return false;
        } catch {}
        try vault.totalNav() returns (uint256 t) {
            if (t + add > vault.globalCap()) return false;
        } catch {}
        return true;
    }
}
