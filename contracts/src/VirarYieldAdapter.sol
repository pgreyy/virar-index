// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAavePool} from "./interfaces/IAavePool.sol";
import {VirarVault} from "./VirarVault.sol";

/// @notice Parks idle vault USDC, WETH and cbBTC in Aave V3 on Base and keeps at least `liquidBps` of each token
/// idle in the vault for withdrawals. Interest shows up as backing above the books; `VirarVault.harvest` shares it.
/// A Morpho USDC vault is a possible second venue and is not wired in this version.
contract VirarYieldAdapter is Ownable2Step {
    using SafeERC20 for IERC20;

    VirarVault public immutable vault;
    IAavePool public immutable pool;
    address public operator;
    uint16 public liquidBps = 1000; // keep 10% idle
    mapping(address => address) public aTokenOf;

    event Parked(address indexed token, uint256 amount);
    event Unparked(address indexed token, uint256 amount);

    error NotOperator();
    error NotListed(address token);
    error KeepLiquid(uint256 idleAfter, uint256 minIdle);

    modifier onlyOperator() {
        if (msg.sender != operator && msg.sender != owner()) revert NotOperator();
        _;
    }

    constructor(address owner_, VirarVault vault_, IAavePool pool_, address operator_) Ownable(owner_) {
        vault = vault_;
        pool = pool_;
        operator = operator_;
    }

    function setOperator(address o) external onlyOwner {
        operator = o;
    }

    function setAToken(address token, address aToken) external onlyOwner {
        aTokenOf[token] = aToken;
    }

    function setLiquidBps(uint16 bps) external onlyOwner {
        liquidBps = bps;
    }

    function parked(address token) external view returns (uint256) {
        address a = aTokenOf[token];
        return a == address(0) ? 0 : IERC20(a).balanceOf(address(this));
    }

    function park(address token, uint256 amount) external onlyOperator {
        address a = aTokenOf[token];
        if (a == address(0)) revert NotListed(token);
        uint256 idle = token == address(vault.usdc()) ? vault.availableUsdc() : IERC20(token).balanceOf(address(vault));
        uint256 total = idle + IERC20(a).balanceOf(address(this));
        uint256 idleAfter = idle - amount;
        uint256 minIdle = total * liquidBps / 10_000;
        if (idleAfter < minIdle) revert KeepLiquid(idleAfter, minIdle);
        vault.pushToAdapter(token, amount);
        IERC20(token).forceApprove(address(pool), amount);
        pool.supply(token, amount, address(this), 0);
        emit Parked(token, amount);
    }

    function unpark(address token, uint256 amount) external onlyOperator {
        if (aTokenOf[token] == address(0)) revert NotListed(token);
        pool.withdraw(token, amount, address(vault));
        emit Unparked(token, amount);
    }
}
