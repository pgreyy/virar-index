// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

/// @notice Asset list (token, Chainlink feed, heartbeat) and strategy specs. The owner can be a multisig.
contract VirarStrategyRegistry is Ownable2Step {
    enum Numeraire { USD, ETH, BTC }

    struct Asset {
        address feed;
        uint32 heartbeat;
        uint8 decimals;
        bool isEquity;
        bool listed;
    }

    struct Slot {
        address stock;
        Numeraire numeraire;
    }

    struct Spec {
        string name;
        uint16 maxSlotBps; // per slot cap (stock + numeraire leg)
        uint16 ethCapBps; // total ETH numeraire legs
        uint16 btcCapBps; // total BTC numeraire legs
        uint16 volTargetBps; // informational, used offchain
        uint16 feeBps; // streaming management fee, per year
        bool active;
        bool dynamicPartners; // slots may pair with any of USDC, WETH, cbBTC (chosen offchain, checked by the oracle)
    }

    uint16 public constant MAX_FEE_BPS = 200;

    address public curator;
    address public immutable usdc;
    address public immutable weth;
    address public immutable cbBtc;

    mapping(address => Asset) public assets;
    Spec[] internal _specs;
    mapping(uint256 => Slot[]) internal _slots;

    event CuratorSet(address curator);
    event AssetSet(address indexed token, address feed, uint32 heartbeat, bool isEquity);
    event StrategyCreated(uint256 indexed id, string name, uint256 slots);
    event StrategyActive(uint256 indexed id, bool active);

    error NotCurator();
    error AssetNotListed(address token);
    error BadSpec();
    error UnknownStrategy(uint256 id);

    modifier onlyCurator() {
        if (msg.sender != curator && msg.sender != owner()) revert NotCurator();
        _;
    }

    constructor(address owner_, address usdc_, address weth_, address cbBtc_) Ownable(owner_) {
        usdc = usdc_;
        weth = weth_;
        cbBtc = cbBtc_;
    }

    function setCurator(address c) external onlyOwner {
        curator = c;
        emit CuratorSet(c);
    }

    /// @notice List or update an asset. USDC is priced at $1 and needs no feed.
    function setAsset(address token, address feed, uint32 heartbeat, bool isEquity) external onlyOwner {
        assets[token] = Asset(feed, heartbeat, IERC20Metadata(token).decimals(), isEquity, true);
        emit AssetSet(token, feed, heartbeat, isEquity);
    }

    function create(Spec calldata spec_, Slot[] calldata slots_) external onlyCurator returns (uint256 id) {
        if (slots_.length == 0 || slots_.length > 16) revert BadSpec();
        if (spec_.maxSlotBps == 0 || spec_.maxSlotBps > 10_000 || spec_.ethCapBps > 10_000 || spec_.btcCapBps > 10_000) {
            revert BadSpec();
        }
        if (spec_.feeBps > MAX_FEE_BPS) revert BadSpec();
        id = _specs.length;
        _specs.push(spec_);
        _specs[id].active = true;
        for (uint256 i; i < slots_.length; i++) {
            Asset memory a = assets[slots_[i].stock];
            if (!a.listed || !a.isEquity) revert AssetNotListed(slots_[i].stock);
            if (!assets[numeraireToken(slots_[i].numeraire)].listed && slots_[i].numeraire != Numeraire.USD) {
                revert AssetNotListed(numeraireToken(slots_[i].numeraire));
            }
            _slots[id].push(slots_[i]);
        }
        emit StrategyCreated(id, spec_.name, slots_.length);
    }

    function setActive(uint256 id, bool active) external onlyCurator {
        if (id >= _specs.length) revert UnknownStrategy(id);
        _specs[id].active = active;
        emit StrategyActive(id, active);
    }

    function numeraireToken(Numeraire n) public view returns (address) {
        if (n == Numeraire.ETH) return weth;
        if (n == Numeraire.BTC) return cbBtc;
        return usdc;
    }

    function spec(uint256 id) external view returns (Spec memory) {
        if (id >= _specs.length) revert UnknownStrategy(id);
        return _specs[id];
    }

    function slots(uint256 id) external view returns (Slot[] memory) {
        if (id >= _specs.length) revert UnknownStrategy(id);
        return _slots[id];
    }

    function count() external view returns (uint256) {
        return _specs.length;
    }

    function asset(address token) external view returns (Asset memory) {
        return assets[token];
    }
}
