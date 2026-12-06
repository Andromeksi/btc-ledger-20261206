# STRATEGY.md — BTC Ledger bot

## The game

Score = final BTC × (1 − worst drawdown). The bot starts with 1 BTC, trades
ETH, SOL and RAY against BTC on 15-minute candles, pays 0.3% per fill, and
every trade is at least 20% of total holdings. Fills happen at the *next*
candle's open; orders on the last step never fill; open positions are
force-sold at the end with the fee. The bot sees no balance feed — it tracks
its own BTC balance, positions and pending orders from its own decisions and
the fill rules (see `main.ts`).

## What the practice window taught

The practice window (1–4 Dec 2026, 288 steps) is a trap for naive bots:

- All three assets end the window up 7–10% vs BTC, but **almost all of it
  arrives in the last 18 hours**; the first 54 hours are flat-to-down chop.
- A single candle's direction predicts nothing: P(up next | up now) ≈ 0.47–
  0.54. The house momentum baseline (buy every up candle, sell every down
  one, 440 trades) scores **0.621** — the 0.3% fee eats it alive.
- A plain trend-follower with tight exits also loses (0.93–0.96): it enters
  late, exits on noise, and pays a round trip (~0.6%) each time.
- Buy-and-hold from step 0 scores 1.054 — but it has no defence at all: on
  the time-reversed window (the same moves, falling) it scores ~0.83.

The winning shape is therefore: **be very selective about entering, hold
through noise once in, exit only on a confirmed multi-hour breakdown.**

## The rules

Per asset, from its own closes (all integer math, basis points):

1. **Enter** only when all three hold:
   - 16-close return (about 4 hours) ≥ **+2.00%** — a persistent move, not a
     one-candle spike;
   - 4-close return ≥ **0%** — the move has not already rolled over;
   - **Breadth:** at least one *other* asset is also up ≥ +1.00% over 16
     closes. Single-asset spikes (often pool noise) never trigger a trade.
2. **Size:** buy **50% of total holdings** per asset. Two assets signalling
   at once fully invest the book; the third is skipped (its buy would be
   rejected for insufficient BTC anyway). Positions are sized from the bot's
   own tracked equity, so a buy is never sent that the replay would reject.
3. **Exit:** sell 100% when the 16-close return falls to **≤ −2.00%** — a
   real multi-hour breakdown, not a 15-minute dip. No trailing stop: in
   backtests stops only added churn (a 1.5% stop turned 3 trades into 45 and
   cut the score from 1.054 to 0.972).
4. **Cooldown:** after an exit, wait **24 steps** (6 hours) before
   re-entering the same asset, so a whipsaw cannot re-enter immediately.
5. **Endgame:** no new buys after step **284** — a position opened later
   cannot earn back its ~0.6% round-trip fee before the forced sale.

## Backtest results

Verified end-to-end: the bot driven in lockstep over the practice candles,
replayed with the house engine (`sim/btc-ledger/ledger.ts`), run twice with
byte-identical decision logs.

| Window | Score | Final BTC | Worst DD | Trades |
|---|---|---|---|---|
| Practice, full (288 steps) — **lockstep replay** | **1.0501** | 1.0725 | 2.09% | 2 |
| Practice, first half (chop) — in-process backtest | 1.000 | 1.000 | 0.0% | 0 |
| Practice, second half (rally) — in-process backtest | 1.049 | 1.069 | 1.9% | 5 |
| Practice, time-reversed (decline) — in-process backtest | 0.998 | 0.999 | 0.4% | 2 |
| Reversed second half (decline) — in-process backtest | 1.000 | 1.000 | 0.0% | 0 |

The stress windows are in-process backtests with synthetic opens (open =
previous close); the full-window row is the real lockstep replay with the
kit's actual opens, so it differs slightly (1.0501 vs 1.049). On the real
replay the bot buys ETH and RAY at step 230 (50% of holdings each, both
filled at the next opens), SOL never signals while cash remains, and both
positions ride the rally to the forced sale — zero rejected orders.

For comparison on the same replay: hold = 1.000 (0 trades), house momentum
baseline = 0.621 (440 trades), buy-and-hold from step 0 = 1.054 (but ~0.83
on the reversed window). The chosen rules give up ~0.5% of the rally case
against buy-and-hold and keep ~99.8% of capital in the decline case — the
right trade when the final window's direction is unknown.

## Determinism and limits

No randomness, no clocks, no network, no I/O besides the lockstep protocol.
One JSON decision per input line, answered before the next line is read.
Stdlib only, BigInt prices throughout, ~190 lines. Two runs on the practice
window produce byte-identical decision logs.
