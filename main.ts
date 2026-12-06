// BTC Ledger bot: broad-trend follower with drawdown control.
//
// Idea (see STRATEGY.md): the 15-minute alt/BTC ratios are mostly noise — a
// single candle's direction predicts nothing (practice window: P(up|up) ~ 0.5).
// The bot therefore only enters when a move is BOTH persistent (the asset is
// up >= +2% over the last 16 closes, ~4h, and not down over the last 4) AND
// broad (at least one other asset is up >= +1% over the same 16 closes).
// It exits when the 16-close return turns <= -2%, and waits 24 steps before
// re-entering the same asset. It never trades in chop, never chases a single
// asset's spike, and never holds a position it opened in the last few steps
// of the window. Sizing is 50% of total holdings per asset, so two assets
// signalling at once fully invest the book and the third is simply skipped.
//
// The bot gets no balance feed, so it tracks its own ledger exactly as the
// house engine does: BTC balance, per-asset quantities, pending orders that
// fill at the next candle's open (or are rejected when the asset has no
// candle at the next step). All prices are BigInts (pBTC); no floats touch
// money. Fully deterministic: no randomness, no clocks, no I/O besides the
// lockstep stdin/stdout protocol.

const STEP_MS = 15 * 60 * 1000;
const START_PBTC = 1000000000000n;
const QTY_PER_UNIT = 1000000000000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;

// Strategy parameters (tuned on the practice window, checked on the window
// split in halves and on the time-reversed window — see STRATEGY.md).
const K_LONG = 16; // long lookback, closes (~4h)
const K_SHORT = 4; // short lookback, closes (~1h)
const BUY_LONG_BPS = 200; // asset up >= +2.00% over K_LONG closes
const BUY_SHORT_BPS = 0; // ...and not down over K_SHORT closes
const BREADTH_BPS = 100; // ...and >= 1 other asset up >= +1.00% over K_LONG
const SELL_LONG_BPS = -200; // exit when 16-close return <= -2.00%
const BUY_PCT = 50; // percent of total holdings per buy
const REENTRY_COOLDOWN = 24; // steps to wait after an exit before re-entering
const NO_BUY_AFTER_STEP = 284; // do not open a position that cannot earn its fee back

const HOLD = { action: 'hold' };

/** Per-asset state. */
class AssetState {
  closes = []; // BigInt closes, in order
  qty = 0n; // units held, in 10^-12 units
  latest = 0n; // latest close, pBTC per unit
  pending = null; // { side, amount, t } | null — amount: buy spend (pBTC) or sell qty
  lastExitStep = -1000;
}

const states = new Map();
function stateOf(asset) {
  let s = states.get(asset);
  if (s === undefined) states.set(asset, (s = new AssetState()));
  return s;
}

let btc = START_PBTC;
let t0 = null; // first close seen: the window's step 0 (steps are window-relative)

/** Window-relative step index of a candle closing at t. */
function stepOf(t) {
  if (t0 === null) t0 = t;
  return Math.round((t - t0) / STEP_MS);
}

/** Total holdings E: BTC balance + every position at its latest close, no fee. */
function equity() {
  let e = btc;
  for (const s of states.values()) {
    if (s.qty > 0n) e += (s.qty * s.latest) / QTY_PER_UNIT;
  }
  return e;
}

/** Return of `closes` over the last k closes, in basis points (integer, floored). Null when not enough history. */
function retBps(closes, k) {
  if (closes.length <= k) return null;
  const now = closes[closes.length - 1];
  const old = closes[closes.length - 1 - k];
  return Number(((now - old) * 10000n) / old);
}

/** Whether `asset` currently shows a confirmed, broad uptrend. */
function buySignal(asset) {
  const s = stateOf(asset);
  const rLong = retBps(s.closes, K_LONG);
  const rShort = retBps(s.closes, K_SHORT);
  if (rLong === null || rShort === null) return false;
  if (rLong < BUY_LONG_BPS || rShort < BUY_SHORT_BPS) return false;
  let others = 0;
  for (const [a, o] of states) {
    if (a === asset) continue;
    const r = retBps(o.closes, K_LONG);
    if (r !== null && r >= BREADTH_BPS) others++;
  }
  return others >= 1;
}

/** The decision for one candle line. */
function decide(line) {
  let c;
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const s = stateOf(asset);
  const step = stepOf(t);

  // A pending order decided on this asset's previous line filled at this
  // candle's open only when this is the very next step; otherwise (gap, or
  // the asset had no candle at the next step) it was rejected.
  if (s.pending !== null) {
    if (t === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        const q = ((s.pending.amount * FEE_NUM) / FEE_DEN) * QTY_PER_UNIT / BigInt(open);
        if (q > 0n) {
          btc -= s.pending.amount;
          s.qty += q;
        }
      } else {
        const gross = (s.pending.amount * BigInt(open)) / QTY_PER_UNIT;
        btc += (gross * FEE_NUM) / FEE_DEN;
        s.qty -= s.pending.amount;
        if (s.qty === 0n) s.lastExitStep = step;
      }
    }
    s.pending = null;
  }

  s.closes.push(BigInt(close));
  s.latest = BigInt(close);

  const held = s.qty > 0n;
  if (!held) {
    if (step - s.lastExitStep < REENTRY_COOLDOWN) return HOLD;
    if (step > NO_BUY_AFTER_STEP) return HOLD;
    if (!buySignal(asset)) return HOLD;
    const spend = (equity() * BigInt(BUY_PCT)) / 100n;
    let waitingBuys = 0n;
    for (const o of states.values()) {
      if (o.pending !== null && o.pending.side === 'buy') waitingBuys += o.pending.amount;
    }
    if (spend <= 0n || spend > btc - waitingBuys) return HOLD;
    s.pending = { side: 'buy', amount: spend, t };
    return { action: 'buy', pct: BUY_PCT };
  }

  // Holding: exit on a confirmed multi-hour breakdown.
  const rLong = retBps(s.closes, K_LONG);
  if (rLong !== null && rLong <= SELL_LONG_BPS) {
    s.pending = { side: 'sell', amount: s.qty, t };
    return { action: 'sell', pct: 100 };
  }
  return HOLD;
}

/** Lines of stdin, split on "\n" alone; each is answered before the next is read. */
async function* stdinLines() {
  let rest = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise((resolve) => process.stdout.once('drain', resolve));
  }
}
