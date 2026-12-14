// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice Share token of one strategy in VirarVaultV2, with EIP-2612 permit. Only the vault mints, burns and escrows.
contract VirarShareV2 is ERC20Permit {
    address public immutable vault;
    uint256 public immutable strategyId;

    error OnlyVault();

    constructor(string memory name_, string memory symbol_, uint256 strategyId_, address vault_)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        vault = vault_;
        strategyId = strategyId_;
    }

    modifier onlyVault() {
        if (msg.sender != vault) revert OnlyVault();
        _;
    }

    function mint(address to, uint256 amount) external onlyVault {
        _mint(to, amount);
    }

    /// @notice Moves shares into the vault for a queued redemption (no allowance needed).
    function escrow(address from, uint256 amount) external onlyVault {
        _transfer(from, vault, amount);
    }

    function burn(address from, uint256 amount) external onlyVault {
        _burn(from, amount);
    }
}

/// @notice Deploys VirarShareV2 tokens for VirarVaultV2 (kept out of the vault to stay under the contract size limit).
/// Only the vault set at construction can create shares, so every share it reports was made for it.
contract VirarShareFactory {
    address public vault;
    address public immutable deployer;

    error OnlyVault();
    error AlreadySet();

    constructor() {
        deployer = msg.sender;
    }

    /// @notice One-time link to the vault (the vault needs the factory's address at construction).
    function setVault(address v) external {
        if (msg.sender != deployer || vault != address(0)) revert AlreadySet();
        vault = v;
    }

    function create(string calldata name, string calldata symbol, uint256 id) external returns (address) {
        if (msg.sender != vault) revert OnlyVault();
        return address(new VirarShareV2(name, symbol, id, msg.sender));
    }
}
