# BTC Ledger — broad-trend trading bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Andromeksi/btc-ledger-20261206/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Andromeksi/btc-ledger-20261206/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) — a bot that starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, scored on final BTC × (1 − worst drawdown).

## How it trades

A broad-trend follower with strict drawdown control (full rules in
[STRATEGY.md](STRATEGY.md)):

- **Enter** only on a confirmed, broad move: the asset is up ≥ +2% over the
  last 16 closes (~4h), not down over the last 4, **and** at least one other
  asset is also up ≥ +1% over 16 closes. Single-asset spikes never trigger.
- **Size** 50% of total holdings per asset; two assets signalling at once
  fully invest the book.
- **Exit** on a confirmed breakdown: 16-close return ≤ −2%. No trailing stop
  — in backtests stops only added fee churn.
- **Cooldown** 24 steps after an exit before re-entering the same asset;
  **no new buys after step 284**.

## Files

- `main.ts` — the bot. Node 22 runs it as-is, stdlib only, fully
  deterministic, BigInt prices throughout. It tracks its own BTC balance,
  positions and pending fills (fills land at the next candle's open) because
  the protocol sends no balance feed.
- `STRATEGY.md` — the decision rules and the backtest numbers behind them.

## Local verification (practice window)

Replayed with the house engine from the kit (`sim/btc-ledger/ledger.ts`),
driven in lockstep over the practice candles:

| | Score (pBTC) | Final BTC | Worst drawdown | Trades |
|---|---|---|---|---|
| This bot | **1,050,128,185,727** | 1.0725 | 2.09% | 2 |
| Hold baseline | 1,000,000,000,000 | 1.000 | 0.0% | 0 |
| Momentum baseline | 620,892,344,722 | 0.788 | 21.2% | 440 |

Two runs on the practice window produce byte-identical decision logs.
