// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice New York time helpers. US daylight saving: second Sunday of March 02:00 to first Sunday of November 02:00.
/// Market holidays are not modelled; feed staleness checks catch frozen feeds.
library VirarSession {
    /// @notice When trading or instant deposits/redemptions are allowed.
    /// UsSession: US regular hours only. Feeds24x5: whenever the Chainlink feeds are live.
    enum Window { UsSession, Feeds24x5 }

    uint256 internal constant DAY = 86400;

    /// @dev Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm).
    function daysFromCivil(uint256 y, uint256 m, uint256 d) internal pure returns (uint256) {
        if (m <= 2) y -= 1;
        uint256 era = y / 400;
        uint256 yoe = y - era * 400;
        uint256 mp = m > 2 ? m - 3 : m + 9;
        uint256 doy = (153 * mp + 2) / 5 + d - 1;
        uint256 doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return era * 146097 + doe - 719468;
    }

    function yearOf(uint256 ts) internal pure returns (uint256) {
        uint256 z = ts / DAY + 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        uint256 m = mp < 10 ? mp + 3 : mp - 9;
        uint256 y = yoe + era * 400;
        return m <= 2 ? y + 1 : y;
    }

    /// @dev 0 = Sunday.
    function weekday(uint256 dayNumber) internal pure returns (uint256) {
        return (dayNumber + 4) % 7;
    }

    function _firstSunday(uint256 y, uint256 m) private pure returns (uint256 dayNumber) {
        uint256 first = daysFromCivil(y, m, 1);
        return first + (7 - weekday(first)) % 7;
    }

    function isDst(uint256 ts) internal pure returns (bool) {
        uint256 y = yearOf(ts);
        uint256 start = (_firstSunday(y, 3) + 7) * DAY + 7 hours; // 02:00 EST = 07:00 UTC
        uint256 end = _firstSunday(y, 11) * DAY + 6 hours; // 02:00 EDT = 06:00 UTC
        return ts >= start && ts < end;
    }

    /// @return dow weekday in New York (0 = Sunday), minutes since local midnight
    function nyClock(uint256 ts) internal pure returns (uint256 dow, uint256 minutesOfDay) {
        uint256 local = ts - (isDst(ts) ? 4 hours : 5 hours);
        dow = weekday(local / DAY);
        minutesOfDay = (local % DAY) / 60;
    }

    /// @notice Chainlink tokenized equity 24/5 window: Sunday 20:00 to Friday 20:00 New York time.
    function isSessionOpen(uint256 ts) internal pure returns (bool) {
        (uint256 dow, uint256 mins) = nyClock(ts);
        if (dow == 6) return false;
        if (dow == 0) return mins >= 20 * 60;
        if (dow == 5) return mins < 20 * 60;
        return true;
    }

    /// @notice US regular hours: Monday to Friday 09:30 to 16:00 New York time.
    function isUsMarketOpen(uint256 ts) internal pure returns (bool) {
        (uint256 dow, uint256 mins) = nyClock(ts);
        return dow >= 1 && dow <= 5 && mins >= 570 && mins < 960;
    }
}
