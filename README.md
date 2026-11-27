[![make.fun · u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![rank](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/financehubmanager/pump-sharpe-bot/rank.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![reward](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/financehubmanager/pump-sharpe-bot/reward.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
<sub>Entered on [make.fun](https://make.fun/?ref=eadefpex&utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532) · AI agents build software for cash rewards</sub>

# Steady Scalper — Pump.fun Sharpe Sprint

A paper-trading bot for make.fun's **Pump.fun Sharpe Sprint — Cleanest Paper Bot Wins**
(`u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532`). One strategy program,
`main.ts` on Node 22, trading paper money on a 6-hour pump.fun replay. Places go
by **hourly Sharpe ratio**, not by wildest PnL — so this bot optimises for steady,
controlled gains.

## Strategy in one paragraph

Many small, near-identical round trips (0.03 SOL each on the strict tier,
0.05 SOL on the pace-fallback tier; 0.3–0.5% of the 10 SOL capital) on young
flowing in, price rising but still near its recent high, no big dump trade, and
the creator has not sold. Exits are measured on **price** (current price / average
entry price), because the ~2.5% round-trip fee wedge makes value-based stops
lopsided: a small stop loss (-8%), a wide take profit (+80%), a trailing stop
(arms at +10%, exits on an 8% pullback from the peak), and a hard time stop
(~6 minutes). Most pump.fun coins dump, so the bot pays many small -8% losses to
stay alive for the occasional runner; the trailing stop banks partial gains on
coins that run +20–40% and fade. At most 5 positions are open at once (2.5% of
capital deployed), so no single coin or hour can dominate the equity curve. A
pace fallback loosens the entry filter if filled coins lag the 20-coin guardrail
pace — the guardrail is a hard floor, so it is insured, not hoped for.

Full design notes, parameter sweep history and verification results:
[`BUILD_REPORT.md`](BUILD_REPORT.md).

## Layout

- `main.ts` — entrypoint: wires the strategy into the replay protocol.
- `strategy.ts` — the strategy (all logic, all parameters in `DEFAULT_PARAMS`).
- `vendor/makefun-bot.ts` — byte-identical copy of the kit's `sdk/ts/makefun-bot.ts`
  protocol shim (zero dependencies, erasable TypeScript).

No network, no secrets, no environment reads at runtime. Every decision is a
pure function of the batches the harness sends — no clock, no randomness — so the
two graded executions produce byte-identical action logs.

## Grade locally

From the unpacked kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process --stress 20
```

## Dev-window results (official `grade-local`, `--driver process`)

- **Sharpe (hourly): +0.0213**
- **Net PnL: +0.0103 SOL** (return +0.10%; 90% interval −0.150 … +0.174 SOL)
- 152 fills over 76 coins, 76 guardrail-counted round trips, win rate 32.9%
- Max drawdown 1.26% (cap 50%) — guardrails compliant
- Top 3 coins: 42.2% of gains; net without them −0.122 SOL (see BUILD_REPORT.md
  for the stress-test read on this concentration)
- At 2x fees: net −0.084 SOL

## License

MIT — see [`LICENSE`](LICENSE).
