// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Share token of one strategy. Only the vault mints and burns.
contract VirarShare is ERC20 {
    address public immutable vault;
    uint256 public immutable strategyId;

    error OnlyVault();

    constructor(string memory name_, string memory symbol_, uint256 strategyId_) ERC20(name_, symbol_) {
        vault = msg.sender;
        strategyId = strategyId_;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != vault) revert OnlyVault();
        _mint(to, amount);
    }

    /// @notice Moves shares into the vault for a queued redemption (no allowance needed).
    function escrow(address from, uint256 amount) external {
        if (msg.sender != vault) revert OnlyVault();
        _transfer(from, vault, amount);
    }

    function burn(address from, uint256 amount) external {
        if (msg.sender != vault) revert OnlyVault();
        _burn(from, amount);
    }
}
