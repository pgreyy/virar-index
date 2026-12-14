// Response of GET /api/state (handoff section 9), plus a few fields the chrome and the deposit card need.
export type Rival = "ETH" | "BTC" | "USDC";
export type Vote = 1 | -1;

export type SlotState = {
  stock: string;
  rival: Rival;
  rivalDaysHeld: number; // sessions since the engine set this partner (whole history for fixed-partner indexes)
  votes: [Vote, Vote, Vote];
  score: -3 | -1 | 1 | 3;
  stockPct: 0 | 33 | 67 | 100;
  ratioDelta: { d21: number; d63: number; d252: number }; // fractional change of R over each of the index's horizons
  horizons: [number, number, number];
  weight: number; // slot weight of the posted target (fraction of NAV)
  riskShare: number;
  distToFlip: { pct: number; pendingDays: number };
};

export type IndexState = {
  id: number;
  key: string;
  name: string;
  setting: "STEADY" | "HIGH_OCTANE";
  dynamicPartners: boolean;
  volTarget: number;
  feeBps: number;
  navPerShare: number;
  tvl: number;
  cap: number;
  ret7d: number | null; // null until the index has that much onchain history
  ret30d: number | null;
  targetsPostedAt: number | null; // unix seconds of the last oracle post
  usdcWeight: number; // posted USDC weight (cash buffer plus USDC legs)
  usdcBook: number; // the index's USDC holdings; instant redemptions are paid from it
  slots: SlotState[];
};

export type ProtocolState = {
  asOf: string;
  engineDate: string; // last market date the engine used
  window: "US_SESSION" | "TWENTY_FOUR_FIVE";
  windowOpen: boolean;
  feedsFresh: boolean;
  basisGuard: boolean;
  nextSignalUtc: string;
  aaveUsdcApy: number;
  partnerScores: { ETH: number; BTC: number; USDC: 0 };
  partnerExposure: { ETH: number; BTC: number };
  partnerSwitches: { date: string; stock: string; from: string; to: string }[];
  partnerScoreHistory: { date: string; ETH: number; BTC: number }[]; // last 90 sessions
  indexes: IndexState[];
  vault: {
    version: 1 | 2; // deployments/active.json
    address: string;
    totalTvl: number;
    globalCap: number;
    exitFeeBps: number;
    offHoursFeeBps: number;
    instantUsdc: number; // idle USDC available for instant redemptions
    parkedUsdc: number;
    liquidBps: number;
  };
};

export type RebalanceEntry = {
  tx: string;
  block: number;
  time: number;
  swaps: { asset: string; side: "BUY" | "SELL"; usd: number; costBps: number }[];
  pnlUsdc: number;
};
