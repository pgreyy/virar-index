// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IAggregatorV3} from "../interfaces/IAggregatorV3.sol";
import {VirarSession} from "./VirarSession.sol";

library VirarPricing {
    error BadPrice(address feed);

    /// @return price USD per whole token, 18 decimals
    /// @return updatedAt timestamp of the latest round
    function read(address feed) internal view returns (uint256 price, uint256 updatedAt) {
        (, int256 answer,, uint256 ts,) = IAggregatorV3(feed).latestRoundData();
        if (answer <= 0) revert BadPrice(feed);
        uint8 dec = IAggregatorV3(feed).decimals();
        price = uint256(answer) * 10 ** (18 - dec);
        updatedAt = ts;
    }

    function isFresh(uint256 updatedAt, uint256 heartbeat, uint256 nowTs) internal pure returns (bool) {
        return updatedAt <= nowTs && nowTs - updatedAt <= heartbeat;
    }

    /// @notice Equity feed rule: window open now, latest round written inside the window, and younger than heartbeat.
    function equityLive(uint256 updatedAt, uint256 heartbeat, uint256 nowTs) internal pure returns (bool) {
        return VirarSession.isSessionOpen(nowTs) && VirarSession.isSessionOpen(updatedAt)
            && isFresh(updatedAt, heartbeat, nowTs);
    }

    /// @notice USD value (18 decimals) of `amount` raw units of a token with `tokenDecimals`.
    function value(uint256 amount, uint256 price, uint8 tokenDecimals) internal pure returns (uint256) {
        return amount * price / 10 ** tokenDecimals;
    }

    /// @notice Raw token units worth `usd` (18 decimals).
    function units(uint256 usd, uint256 price, uint8 tokenDecimals) internal pure returns (uint256) {
        return usd * 10 ** tokenDecimals / price;
    }
}
