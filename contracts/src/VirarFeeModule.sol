// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @notice Streaming management fee, paid by minting new shares to the treasury. The rate comes from each strategy
/// spec (default 0.50% a year, capped at MAX_FEE_BPS). No performance fee.
contract VirarFeeModule is Ownable2Step {
    uint16 public constant DEFAULT_FEE_BPS = 50;
    uint16 public constant MAX_FEE_BPS = 200;
    uint256 internal constant YEAR = 365 days;

    address public treasury;

    event TreasurySet(address treasury);

    constructor(address owner_, address treasury_) Ownable(owner_) {
        treasury = treasury_;
    }

    function setTreasury(address t) external onlyOwner {
        treasury = t;
        emit TreasurySet(t);
    }

    /// @notice Shares to mint so the treasury owns feeBps * elapsed / year of the strategy after minting.
    function feeShares(uint256 supply, uint256 elapsed, uint256 feeBps) external pure returns (uint256) {
        if (feeBps > MAX_FEE_BPS) feeBps = MAX_FEE_BPS;
        if (supply == 0 || elapsed == 0 || feeBps == 0) return 0;
        uint256 f = feeBps * 1e18 * elapsed / (10_000 * YEAR); // fraction of NAV, 18 decimals
        if (f >= 1e18) f = 1e18 - 1;
        return supply * f / (1e18 - f);
    }
}
