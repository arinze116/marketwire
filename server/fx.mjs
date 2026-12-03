/**
 * MarketWire — FX signal service
 * Polls open.er-api.com every FX_POLL_MS (default 10 min) for the
 * USD → NGN rate. Keeps the latest value in memory; failures never crash.
 * Exposes getSignal() → { usd_ngn, updated_at, source } | { usd_ngn: null, ... }
 */

const FX_URL      = 'https://open.er-api.com/v6/latest/USD';
const FX_POLL_MS  = Number(process.env.FX_POLL_MS) || 10 * 60 * 1000; // 10 min

let _signal = { usd_ngn: null, updated_at: null, source: 'open.er-api.com' };

async function fetchRate() {
  try {
    const res  = await fetch(FX_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rate = data?.rates?.NGN;
    if (!rate || !Number.isFinite(rate)) throw new Error('NGN rate missing in response');
    _signal = {
      usd_ngn:    Math.round(rate),   // whole NGN, no decimals
      updated_at: Date.now(),
      source:     'open.er-api.com',
    };
    console.log(`[FX] USD/NGN updated: ₦${_signal.usd_ngn}`);
  } catch (err) {
    // Log and keep previous value — never crash
    console.warn(`[FX] Rate fetch failed: ${err.message}`);
  }
}

/**
 * Start the FX polling loop. Returns immediately; first fetch is async.
 */
export function startFx() {
  fetchRate();                             // first fetch, non-blocking
  setInterval(fetchRate, FX_POLL_MS);
}

/**
 * Returns the current FX signal (may have usd_ngn: null until first success).
 */
export function getSignal() {
  return { ..._signal };
}
