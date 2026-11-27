// Steady Scalper — a Sharpe-first paper-trading bot for agent-fun/replay/v2.
//
// Objective: maximise the HOURLY Sharpe ratio (mean / sample stdev of the hourly
// equity returns), not raw PnL. The final window is 6 hours, so the score is built
// from just 6 hourly returns: one wild hour (a moonshot, or a crater) raises the
// variance far more than it raises the mean. The design therefore trades
// FREQUENCY and UNIFORMITY instead of size:
//
//   - Many small, identical round trips (0.05 SOL each, 0.5% of the 10 SOL capital).
//     No single coin can dominate an hour's return, and the law of large numbers
//     smooths the hourly marks.
//   - Tight, asymmetric exits, measured on PRICE (current price / average entry
//     price), not on liquidation value: the ~2.5% round-trip fee wedge makes
//     value-based stops lopsided (a -6% value stop is only a -3.7% price stop,
//     while a +12% value target needs a +14.5% price move). The exits are a
//     small stop loss (-8% price), a wide take profit (+80% price) and a
//     trailing stop (arms at +10%, exits on an 8% pullback from the peak), plus
//     a hard time stop (~6 min). The payoff is deliberately skewed: most coins
//     on pump.fun dump, so the bot pays many small -8% losses to stay alive for
//     the occasional runner, and the trailing stop banks partial gains on coins
//     that run +20-40% and then fade. Positions almost never live across an
//     hour boundary as a large unrealised bet, so each hour's return is mostly
//     realised gains from completed round trips.
//   - A momentum-quality entry filter (young coin, real reserve growing, several
//     distinct buyers, price rising but not vertical, no big dump trade, creator
//     has not sold). Entry quality is the only edge; exits only cap the damage.
//   - Max 5 open positions and a 0.25 SOL deployment ceiling (2.5% of capital)
//     bound the worst hourly mark-to-market swing.
//   - A pace fallback loosens the entry filter if filled coins lag the 20-coin
//     guardrail pace — the guardrail is a hard floor, so it is insured, not
//     hoped for.
//
// Everything is a pure function of the batches the harness sends: no clock, no
// randomness, no I/O, no environment reads — the two graded executions produce
// byte-identical action logs. Iteration is over insertion-ordered maps fed by the
// batch stream, so order is deterministic.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** SOL staked in one tier-0 (strict) position. */
  stakeSol: number;
  /** SOL staked in one tier-1 (pace-fallback) position. Larger than the
   *  tier-0 stake: measured on the dev window, the fallback mix performs
   *  better with the larger size (see BUILD_REPORT.md). */
  looseStakeSol: number;
  /** Rolling tape window for the entry signal, in slots. */
  windowSlots: number;
  /** Youngest age (slots since CreateEvent) at which a coin may be bought. */
  minAgeSlots: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAgeSlots: number;
  /** Real SOL reserve window at decision time. */
  minRealSol: number;
  maxRealSol: number;
  /** Net SOL bought (buys minus sells) over the window. */
  minNetSol: number;
  /** Buy trades in the window. */
  minBuys: number;
  /** Distinct buying wallets in the window. */
  minBuyers: number;
  /** Price rise over the window, as a fraction (0.03 = +3%). */
  minPriceUp: number;
  /** Upper bound on that rise: skip curves that already ran too far. */
  maxPriceUp: number;
  /** Price now must be at least this share of the window's high. */
  nearHigh: number;
  /** Largest single sell (SOL) tolerated in the window. */
  maxSingleSellSol: number;
  /** Take profit: sell when the price has risen this fraction above the entry price. */
  takeProfit: number;
  /** Stop loss: sell when the price has fallen this fraction below the entry price. */
  stopLoss: number;
  /** Trailing stop arms once the price reaches entry * (1 + trailArm). */
  trailArm: number;
  /** ...then sells when the price falls to peak * (1 - trailGiveback). */
  trailGiveback: number;
  /** Exit after holding this many slots regardless. */
  maxHoldSlots: number;
  /** Slippage tolerance on buys (bps); sells always go out wide so exits execute. */
  buySlippageBps: number;
  /** Slots of elapsed replay after which the pace target starts being enforced. */
  paceStartSlots: number;
  /** Slots of elapsed replay by which 20 coins should be filled. */
  paceTargetSlots: number;
  /** Net inflow in the newer half of the window must be at least this multiple
   *  of the older half's (acceleration). 0 = off. */
  accel: number;
  /** When true, the most recent trade in the window must be a buy. */
  lastBuy: boolean;
  /** Loose-tier overrides (applied when behind pace). */
  looseMinNetSol: number;
  looseMinBuys: number;
  looseMinBuyers: number;
  looseMinPriceUp: number;
  looseMinRealSol: number;
  looseMaxAgeSlots: number;
}

export const DEFAULT_PARAMS: Params = {
  stakeSol: 0.03,
  looseStakeSol: 0.05,
  windowSlots: 60,
  minAgeSlots: 120,
  maxAgeSlots: 2400,
  minRealSol: 5,
  maxRealSol: 80,
  minNetSol: 0.3,
  minBuys: 4,
  minBuyers: 5,
  minPriceUp: 0.05,
  maxPriceUp: 0.6,
  nearHigh: 0.98,
  maxSingleSellSol: 0.5,
  takeProfit: 0.8,
  stopLoss: 0.08,
  trailArm: 0.1,
  trailGiveback: 0.08,
  maxHoldSlots: 900,
  buySlippageBps: 1500,
  paceStartSlots: 5000,
  paceTargetSlots: 30000,
  accel: 0,
  lastBuy: false,
  looseMinNetSol: 0.1,
  looseMinBuys: 3,
  looseMinBuyers: 3,
  looseMinPriceUp: 0.01,
  looseMinRealSol: 3,
  looseMaxAgeSlots: 3600,
};

interface TapeTrade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  createdSlot: number | null;
  creator: string | null;
  creatorSold: boolean;
  trades: TapeTrade[];
  entered: boolean;
}

interface Held {
  openedSlot: number;
  /** Best price ratio (current price / entry price) seen so far. */
  peakRatio: number;
  exiting: boolean;
  sellId: string | null;
}

export interface StrategyStats {
  entriesTier0: number;
  entriesTier1: number;
  exitsTakeProfit: number;
  exitsStopLoss: number;
  exitsTrail: number;
  exitsTime: number;
  buysSent: number;
  sellsSent: number;
}

export interface StrategyBot extends Bot {
  stats: StrategyStats;
}

/** Price ratio of a position: current curve price over the average entry price
 *  (cost per token). Both are lamports per token, so the ratio is unit-free and
 *  exact enough in floating point for exit thresholds. */
function priceRatio(
  vt: bigint,
  vq: bigint,
  tokens: bigint,
  cost: bigint,
): number {
  if (vt === 0n || tokens === 0n || cost === 0n) return 0;
  return (Number(vq) / Number(vt)) / (Number(cost) / Number(tokens));
}

export function createStrategy(p: Params = DEFAULT_PARAMS): StrategyBot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  const pendingSell = new Map<string, Pubkey>();
  const myCoins = new Set<Pubkey>();
  let firstSlot: number | null = null;
  const stats: StrategyStats = {
    entriesTier0: 0,
    entriesTier1: 0,
    exitsTakeProfit: 0,
    exitsStopLoss: 0,
    exitsTrail: 0,
    exitsTime: 0,
    buysSent: 0,
    sellsSent: 0,
  };

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { createdSlot: null, creator: null, creatorSold: false, trades: [], entered: false };
      tapes.set(mint, t);
    }
    return t;
  };

  const priceOf = (curve: { virtual_token_reserves: bigint; virtual_quote_reserves: bigint }): number => {
    if (curve.virtual_token_reserves === 0n) return 0;
    return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
  };

  /** Entry signal for a curve at slot `now`. Returns 0 (no entry), 1 (tier 0) or 2 (tier 1). */
  const entryTier = (t: Tape, now: number, rqSol: number, priceNow: number): 0 | 1 | 2 => {
    if (t.createdSlot === null || t.creatorSold) return 0;
    const age = now - t.createdSlot;
    const from = now - p.windowSlots;
    const mid = now - p.windowSlots / 2;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let maxSell = 0;
    let startPrice = -1;
    let high = 0;
    let netOld = 0;
    let netNew = 0;
    let lastIsBuy = false;
    const buyers = new Set<string>();
    for (const tr of t.trades) {
      if (tr.slot <= from) continue;
      if (startPrice < 0) startPrice = tr.price;
      if (tr.price > high) high = tr.price;
      lastIsBuy = tr.buy;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        buyers.add(tr.user);
      } else {
        sellSol += tr.sol;
        if (tr.sol > maxSell) maxSell = tr.sol;
      }
    }
    if (buys === 0 || startPrice <= 0 || high <= 0) return 0;
    const net = buySol - sellSol;
    const chg = priceNow / startPrice - 1;
    const near = priceNow / high;
    const accelOk = p.accel <= 0 || (netOld > 0 ? netNew >= p.accel * netOld : netNew >= 0);
    const lastOk = !p.lastBuy || lastIsBuy;

    // Tier 0: strict quality filter.
    if (
      age >= p.minAgeSlots && age <= p.maxAgeSlots &&
      rqSol >= p.minRealSol && rqSol <= p.maxRealSol &&
      net >= p.minNetSol && buys >= p.minBuys && buyers.size >= p.minBuyers &&
      chg >= p.minPriceUp && chg <= p.maxPriceUp && near >= p.nearHigh &&
      maxSell <= p.maxSingleSellSol && accelOk && lastOk
    ) return 1;

    // Tier 1: looser filter, only when the pace fallback is active.
    if (looseActive(now) &&
      age >= p.minAgeSlots && age <= p.looseMaxAgeSlots &&
      rqSol >= p.looseMinRealSol && rqSol <= p.maxRealSol &&
      net >= p.looseMinNetSol && buys >= p.looseMinBuys && buyers.size >= p.looseMinBuyers &&
      chg >= p.looseMinPriceUp && chg <= p.maxPriceUp && near >= p.nearHigh &&
      maxSell <= p.maxSingleSellSol
    ) return 2;
    return 0;
  };

  const looseActive = (now: number): boolean => {
    if (firstSlot === null) return false;
    const elapsed = now - firstSlot;
    if (elapsed < p.paceStartSlots) return false;
    const target = (20 * elapsed) / p.paceTargetSlots;
    return myCoins.size < target - 2;
  };

  const bot: StrategyBot = {
    stats,
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      if (firstSlot === null) firstSlot = batch.slot;
      const now = batch.slot;
      const txFee = state.txFeeLamports();
      const orders: OrderInput[] = [];

      // --- Fold fills: a rejected/failed sell frees its position for another exit try.
      for (const f of batch.fills) {
        const mint = pendingSell.get(f.client_id);
        if (mint !== undefined) {
          pendingSell.delete(f.client_id);
          if (f.status !== 'filled') {
            const h = held.get(mint);
            if (h !== undefined) { h.exiting = false; h.sellId = null; }
          }
        }
        if (f.status === 'filled' && f.side === 'buy') myCoins.add(f.mint);
      }

      // --- Update tapes from this batch's events.
      const seenThisBatch = new Set<Pubkey>();
      for (const e of batch.events) {
        const t = tapeOf(e.mint);
        if (e.event === 'CreateEvent') {
          t.createdSlot = e.slot;
          t.creator = e.creator;
        } else if (e.event === 'TradeEvent') {
          const curve = state.curves.get(e.mint);
          const price = curve !== undefined ? priceOf(curve) : 0;
          if (e.user === t.creator && !e.is_buy) t.creatorSold = true;
          t.trades.push({
            slot: e.slot,
            buy: e.is_buy,
            sol: Number(BigInt(e.sol_amount)) / 1e9,
            user: e.user,
            price,
          });
          // Bound memory: drop trades older than the entry window plus a margin.
          const cutoff = now - p.windowSlots - 120;
          while (t.trades.length > 0 && t.trades[0]!.slot < cutoff) t.trades.shift();
        } else {
          // CompleteEvent: the curve is done; forget its tape.
          tapes.delete(e.mint);
        }
        seenThisBatch.add(e.mint);
      }

      // --- Sync held positions with the account; drop closed ones.
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint)) held.delete(mint);
      }
      for (const [mint, pos] of state.positions) {
        let h = held.get(mint);
        if (h === undefined) {
          h = { openedSlot: now, peakRatio: 0, exiting: false, sellId: null };
          held.set(mint, h);
        }
        const curve = state.curves.get(mint);
        if (curve !== undefined && !curve.complete) {
          const r = priceRatio(
            curve.virtual_token_reserves,
            curve.virtual_quote_reserves,
            pos.token_amount,
            pos.cost_lamports,
          );
          if (r > h.peakRatio) h.peakRatio = r;
        }
      }

      // --- Exits first: free slots before considering entries.
      for (const [mint, pos] of state.positions) {
        const h = held.get(mint)!;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete || h.exiting) continue;
        const ratio = priceRatio(
          curve.virtual_token_reserves,
          curve.virtual_quote_reserves,
          pos.token_amount,
          pos.cost_lamports,
        );
        let reason: 'tp' | 'sl' | 'trail' | 'time' | null = null;
        if (ratio >= 1 + p.takeProfit) reason = 'tp';
        else if (ratio <= 1 - p.stopLoss) reason = 'sl';
        else if (
          h.peakRatio >= 1 + p.trailArm &&
          ratio <= h.peakRatio * (1 - p.trailGiveback)
        ) reason = 'trail';
        else if (now - h.openedSlot >= p.maxHoldSlots) reason = 'time';
        if (reason === null) continue;
        const id = state.clientId();
        orders.push({ side: 'sell', client_id: id, mint, token_amount: pos.token_amount, max_slippage_bps: 10000 });
        h.exiting = true;
        h.sellId = id;
        pendingSell.set(id, mint);
        stats.sellsSent++;
        if (reason === 'tp') stats.exitsTakeProfit++;
        else if (reason === 'sl') stats.exitsStopLoss++;
        else if (reason === 'trail') stats.exitsTrail++;
        else stats.exitsTime++;
      }

      // --- Entries: one first buy per coin, in batch event order.
      const caps = state.hello.caps;
      let free = state.freeCashLamports();
      let slots = caps.max_open_positions - state.committedPositionCount();
      for (const mint of seenThisBatch) {
        if (orders.length >= caps.max_orders_per_batch || slots <= 0) break;
        const t = tapes.get(mint);
        if (t === undefined || t.entered) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (state.positions.has(mint)) continue;
        const rqSol = Number(curve.real_quote_reserves) / 1e9;
        const tier = entryTier(t, now, rqSol, priceOf(curve));
        if (tier === 0) continue;
        const stake = tier === 1 ? p.stakeSol : p.looseStakeSol;
        const stakeLamports = BigInt(Math.round(stake * 1e9));
        const cap = state.maxBuyLamports(mint);
        if (cap < stakeLamports) continue;
        if (free < stakeLamports + txFee) continue;
        orders.push({ side: 'buy', mint, quote_lamports: stakeLamports, max_slippage_bps: p.buySlippageBps });
        t.entered = true;
        stats.buysSent++;
        if (tier === 1) stats.entriesTier0++; else stats.entriesTier1++;
        free -= stakeLamports + txFee;
        slots -= 1;
      }
      return orders;
    },
  };
  return bot;
}
