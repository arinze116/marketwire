/**
 * MarketWire — Fuel signal service
 * Polls https://nairaprice.ng/fuel every FUEL_POLL_MS (default 30 min).
 * Parses national average prices for PMS (petrol), AGO (diesel),
 * DPK (kerosene), and LPG (cooking gas — may be absent → null).
 * Keeps last-good values in memory; failures never crash the server.
 *
 * Exposes getSignalFuel() → { pms, pms_range, ago, dpk, lpg, source, updated_at }
 */

const FUEL_URL     = 'https://nairaprice.ng/fuel';
const LPG_URL      = 'https://naijacheck.nnamdimichael020.workers.dev/charts/depot-lpg';
const FUEL_POLL_MS = Number(process.env.FUEL_POLL_MS) || 30 * 60 * 1000; // 30 min

let _signal = {
  pms:       null,
  pms_range: null,
  ago:       null,
  dpk:       null,
  lpg:       null,
  lpg_note:  null,
  source:    'nairaprice.ng',
  updated_at: null,
};

/**
 * Extraction strategy (manager hotfix, 2026-12-03): the page encodes ₦ as
 * the HTML entity &#8358; and states each product's price on labelled lines
 * like "Petrol (PMS): ₦1,341 per litre" / "Cooking Gas (LPG): ₦N/A per kg".
 * We decode entities first, then anchor on those labelled lines — a bare
 * number hunt near a label previously mistook the year "2024" in prose for
 * an LPG price. Values must also fall inside plausible bands, else null.
 */
const BANDS = { PMS: [500, 3000], AGO: [800, 4000], DPK: [800, 5000], LPG: [500, 4000] };

function decodeEntities(s) {
  return s.replace(/&#8358;/g, '₦').replace(/&amp;/g, '&');
}

function extractPrice(html, code) {
  const re = new RegExp(code + '\\)[^<]{0,80}?₦\\s*([\\d,]+|N/A)', 'i');
  const m = html.match(re);
  if (!m || m[1] === 'N/A') return null;
  const n = Number(m[1].replace(/,/g, ''));
  const [lo, hi] = BANDS[code] || [0, Infinity];
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
}

/**
 * PMS range from the first hero-card range element:
 * <span class="fp-hero-card__range">₦1,150–1,410</span> (after decoding).
 * Returns "LOW–HIGH" or null.
 */
function extractRange(html) {
  const m = html.match(/fp-hero-card__range">₦([\d,]+)–([\d,]+)/);
  if (!m) return null;
  const lo = Number(m[1].replace(/,/g, ''));
  const hi = Number(m[2].replace(/,/g, ''));
  return lo > 0 && hi > lo ? `${lo}–${hi}` : null;
}

/**
 * LPG (manager addition, 2026-12-04): nairaprice.ng lists cooking gas as
 * N/A, so the LPG signal comes from the depot-price monitor that tracks
 * petroleumprice.ng's published depot tables (median ₦/kg, refreshed ~3h).
 * Anchored on the "Latest stored reading" block — never a bare number hunt —
 * and band-checked (depot LPG ₦800–2,200/kg). Failure keeps the last value.
 */
async function fetchLpg() {
  try {
    const res = await fetch(LPG_URL, {
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'MarketWire/1.0 (+https://github.com/arinze116/marketwire)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = decodeEntities(await res.text());
    const anchor = html.indexOf('Latest stored reading');
    if (anchor < 0) throw new Error('anchor not found');
    const m = html.slice(anchor, anchor + 600).match(/₦([\d,]+(?:\.\d+)?)\/kg/);
    if (!m) throw new Error('no price after anchor');
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n >= 800 && n <= 2200) {
      _signal = { ..._signal, lpg: n, lpg_note: 'Depot median' };
      console.log(`[Fuel] LPG depot median: ${n}`);
    }
  } catch (err) {
    console.warn(`[Fuel] LPG fetch failed: ${err.message}`);
  }
}

async function fetchFuel() {
  fetchLpg();
  try {
    const res = await fetch(FUEL_URL, {
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'MarketWire/1.0 (+https://github.com/marketwire)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = decodeEntities(await res.text());

    const pms  = extractPrice(html, 'PMS');
    const ago  = extractPrice(html, 'AGO');
    const dpk  = extractPrice(html, 'DPK');
    const lpg  = extractPrice(html, 'LPG');
    const pms_range = extractRange(html);

    // Only update if we got at least one price (partial updates are fine)
    if (pms || ago || dpk) {
      _signal = {
        pms:       pms       ?? _signal.pms,
        pms_range: pms_range ?? _signal.pms_range,
        ago:       ago       ?? _signal.ago,
        dpk:       dpk       ?? _signal.dpk,
        lpg:       lpg       ?? _signal.lpg,  // may remain null — handled in UI
        lpg_note:  _signal.lpg_note,
        source:    'nairaprice.ng',
        updated_at: Date.now(),
      };
      console.log(`[Fuel] PMS:${_signal.pms} AGO:${_signal.ago} DPK:${_signal.dpk} LPG:${_signal.lpg}`);
    } else {
      console.warn('[Fuel] No prices parsed from page — retaining last values');
    }
  } catch (err) {
    console.warn(`[Fuel] Fetch failed: ${err.message}`);
  }
}

export function startFuel() {
  fetchFuel();
  setInterval(fetchFuel, FUEL_POLL_MS);
}

export function getSignalFuel() {
  return { ..._signal };
}
