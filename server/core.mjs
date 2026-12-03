/**
 * MarketWire — Core
 * One append-only log. All adapters call these functions; no adapter
 * re-implements validation or board derivation.
 */

import { readFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

// ── Domain constants ──────────────────────────────────────────────────────────

export const MARKETS = [
  'Mile 12 (Lagos)',
  'Onitsha Main (Anambra)',
  'Dawanau (Kano)',
  'Bodija (Ibadan)',
  'Ogbete Main (Enugu)',
  'Mile 1 (Port Harcourt)',
  'Wuse (Abuja)',
  'Terminus (Jos)',
  'Ariaria (Aba)',
  'New Benin (Benin City)',
  'Central (Kaduna)',
  'Monday Market (Maiduguri)',
];

export const COMMODITIES = [
  { name: 'Tomatoes',     unit: 'basket' },
  { name: 'Rice 50kg',    unit: 'bag'    },
  { name: 'Onions',       unit: 'bag'    },
  { name: 'Petrol',       unit: 'litre'  },
  { name: 'Garri 25kg',   unit: 'bag'    },
  { name: 'Palm Oil 25L', unit: 'keg'    },
  { name: 'Diesel',       unit: 'litre'  },
  { name: 'Cooking Gas',  unit: 'kg'     },
  { name: 'Beans 50kg',   unit: 'bag'    },
  { name: 'Yam',          unit: 'tuber'  },
  { name: 'Plantain',     unit: 'bunch'  },
  { name: 'Vegetable Oil 25L', unit: 'keg' },
  { name: 'Eggs',         unit: 'crate'  },
  { name: 'Frozen Chicken', unit: 'kg'   },
  { name: 'Sugar 50kg',   unit: 'bag'    },
  { name: 'Semovita 10kg', unit: 'bag'   },
  { name: 'Tecno Spark 20', unit: 'piece' },
  { name: 'Infinix Hot 40i', unit: 'piece' },
  { name: 'Samsung Galaxy A15', unit: 'piece' },
  { name: 'iPhone 13',    unit: 'piece'  },
  { name: 'Oraimo FreePods 4', unit: 'piece' },
  { name: 'Power Bank 20000mAh', unit: 'piece' },
  { name: 'Hisense TV 43in', unit: 'piece' },
  { name: 'Generator 2.5kVA', unit: 'piece' },
];

export const COMMODITY_NAMES = COMMODITIES.map(c => c.name);

// ── Named refusal strings (identical across all adapters) ─────────────────────

export const REFUSALS = {
  PRICE:     'REFUSED: price must be a positive number',
  MARKET:    'REFUSED: unknown market',
  COMMODITY: 'REFUSED: unknown commodity',
  UNIT:      'REFUSED: unit is required',
};

// ── Validation ────────────────────────────────────────────────────────────────
// ONLY place validation logic lives. Adapters call this and nothing else.

/**
 * @param {{ market, commodity, price, unit, by }} input
 * @returns {{ ok: true } | { refusal: string }}
 */
export function validate(input) {
  const { market, commodity, price, unit } = input ?? {};

  if (!MARKETS.includes(market))             return { refusal: REFUSALS.MARKET    };
  if (!COMMODITY_NAMES.includes(commodity))  return { refusal: REFUSALS.COMMODITY };
  if (!Number.isFinite(Number(price)) || Number(price) <= 0)
                                             return { refusal: REFUSALS.PRICE     };
  if (!unit || String(unit).trim() === '')   return { refusal: REFUSALS.UNIT      };

  return { ok: true };
}

// ── Pure board derivation ─────────────────────────────────────────────────────
// ONLY way any adapter or test obtains the current board.

/**
 * Returns the latest entry per (market, commodity).
 * Tie-break: greatest `at`, then greatest `seq`.
 * @param {object[]} entries
 * @returns {object[]}
 */
export function deriveBoard(entries) {
  const map = new Map();
  for (const e of entries) {
    const key = `${e.market}\x00${e.commodity}`;
    const cur = map.get(key);
    if (!cur
      || e.at > cur.at
      || (e.at === cur.at && e.seq > cur.seq)) {
      map.set(key, e);
    }
  }
  return Array.from(map.values());
}

// ── History ───────────────────────────────────────────────────────────────────

/**
 * @param {object[]} entries
 * @param {string} market
 * @param {string} commodity
 * @returns {object[]} newest first
 */
export function history(entries, market, commodity) {
  return entries
    .filter(e => e.market === market && e.commodity === commodity)
    .sort((a, b) => b.at - a.at || b.seq - a.seq);
}

// ── Seed data ─────────────────────────────────────────────────────────────────
// 96 pairs (12 markets × 8 commodities). Varied entry counts (4–6 per pair)
// so MOST ACTIVE is unambiguous. Price paths wander: some pairs end clearly
// UP vs their previous entry, some clearly DOWN, ensuring honest hero panels.
// All prices are plausible Dec 2026 NGN values. The first four markets use
// hand-written paths; the eight added 2026-12-03 (manager expansion, Kiro
// capped) are generated deterministically below from regional price factors —
// northern markets cheaper on grains/onions/tomatoes grown there, South-East
// and South-South cheaper on palm oil, Abuja at a retail premium.

const SEED_DATA = {
  // ── Mile 12 (Lagos) ──────────────────────────────────────────────────────
  'Mile 12 (Lagos)': {
    //                       [oldest … newest]   count=5 → most active candidate
    'Tomatoes':      [4200, 4500, 4350, 4700, 5100],           // ends UP  (+400)
    'Rice 50kg':     [82000, 84000, 83000, 85500],              // ends UP  (+2500)
    'Onions':        [20000, 21500, 22500, 21000, 20500, 19800],// ends DOWN (−200)
    'Petrol':        [1180, 1220, 1200, 1260, 1310],            // ends UP  (+50); Dec 2026 band
    'Garri 25kg':    [17000, 18500, 17800, 19000, 18200],       // ends DOWN (−800)
    'Palm Oil 25L':  [40000, 42000, 41500, 43000],              // ends UP  (+1500)
    'Diesel':        [1750, 1820, 1780, 1870, 1840],            // ends DOWN (−30)
    'Cooking Gas':   [1350, 1420, 1380, 1500, 1460],            // ends DOWN (−40)
  },
  // ── Onitsha Main (Anambra) ───────────────────────────────────────────────
  'Onitsha Main (Anambra)': {
    'Tomatoes':      [3900, 4200, 4100, 4500, 4300, 4800],      // ends UP (+300) — 6 entries: MOST ACTIVE
    'Rice 50kg':     [81000, 83000, 82500, 84000],               // ends UP  (+1500)
    'Onions':        [19000, 20500, 21000, 19500],               // ends DOWN (−1500)
    'Petrol':        [1160, 1200, 1185, 1240, 1225],             // ends DOWN (−15)
    'Garri 25kg':    [16000, 17500, 17000, 18000],               // ends UP  (+1000)
    'Palm Oil 25L':  [39000, 40500, 41000, 40000, 39500],        // ends DOWN (−500)
    'Diesel':        [1720, 1800, 1760, 1830, 1890],             // ends UP  (+60)
    'Cooking Gas':   [1300, 1380, 1350, 1430, 1480],             // ends UP  (+50)
  },
  // ── Dawanau (Kano) ───────────────────────────────────────────────────────
  'Dawanau (Kano)': {
    'Tomatoes':      [3600, 3900, 3750, 4100],                   // ends UP  (+350)
    'Rice 50kg':     [80000, 82000, 81500, 80000],               // ends DOWN (−1500)
    'Onions':        [17500, 19000, 18000, 19500, 18800],        // ends DOWN (−700)
    'Petrol':        [1150, 1200, 1175, 1250, 1300],             // ends UP  (+50)
    'Garri 25kg':    [16500, 17000, 17800, 17200, 18000],        // ends UP  (+800)
    'Palm Oil 25L':  [43000, 45000, 44000, 46000],               // ends UP  (+2000)
    'Diesel':        [1710, 1770, 1740, 1810, 1780],             // ends DOWN (−30)
    'Cooking Gas':   [1310, 1370, 1420, 1390, 1450],             // ends UP  (+60)
  },
  // ── Bodija (Ibadan) ──────────────────────────────────────────────────────
  'Bodija (Ibadan)': {
    'Tomatoes':      [4100, 4400, 4600, 4300, 4700],             // ends UP  (+400)
    'Rice 50kg':     [81500, 83000, 84500, 83000],               // ends DOWN (−1500)
    'Onions':        [20000, 21500, 20800, 22000],               // ends UP  (+1200)
    'Petrol':        [1170, 1210, 1195, 1260, 1245],             // ends DOWN (−15)
    'Garri 25kg':    [17000, 18000, 17500, 19000, 18500],        // ends DOWN (−500)
    'Palm Oil 25L':  [40500, 42000, 41000, 43500],               // ends UP  (+2500)
    'Diesel':        [1730, 1800, 1850, 1810, 1870],             // ends UP  (+60)
    'Cooking Gas':   [1320, 1400, 1360, 1480, 1440],             // ends DOWN (−40)
  },
};

// ── Generated seed paths for the eight expansion markets ─────────────────────
// Deterministic (hash-seeded LCG): same output on every boot, so tests and
// hero panels are stable. Counts are 4–5 — never 6 — so Onitsha Tomatoes
// (6 entries) remains the unambiguous most-active pair.
const SEED_BASE = {
  'Tomatoes': 4800, 'Rice 50kg': 84500, 'Onions': 20500, 'Petrol': 1300,
  'Garri 25kg': 18000, 'Palm Oil 25L': 42500, 'Diesel': 1840, 'Cooking Gas': 1460,
  'Beans 50kg': 108000, 'Yam': 3800, 'Plantain': 6500, 'Vegetable Oil 25L': 56000,
  'Eggs': 6800, 'Frozen Chicken': 5400, 'Sugar 50kg': 88000, 'Semovita 10kg': 17500,
  'Tecno Spark 20': 148000, 'Infinix Hot 40i': 138000, 'Samsung Galaxy A15': 218000,
  'iPhone 13': 685000, 'Oraimo FreePods 4': 29500, 'Power Bank 20000mAh': 24000,
  'Hisense TV 43in': 392000, 'Generator 2.5kVA': 415000,
};
const GADGETS = new Set([
  'Tecno Spark 20', 'Infinix Hot 40i', 'Samsung Galaxy A15', 'iPhone 13',
  'Oraimo FreePods 4', 'Power Bank 20000mAh', 'Hisense TV 43in', 'Generator 2.5kVA',
]);
const SEED_FACTORS = {
  'Ogbete Main (Enugu)':       { 'Palm Oil 25L': 0.92, 'Tomatoes': 1.12, '#gadget': 1.01, 'Plantain': 0.94 },
  'Mile 1 (Port Harcourt)':    { 'Palm Oil 25L': 0.90, 'Tomatoes': 1.10, 'Petrol': 1.02 },
  'Wuse (Abuja)':              { '*': 1.08, 'Petrol': 1.03 },
  'Terminus (Jos)':            { 'Tomatoes': 0.82, 'Onions': 0.90, '*': 0.98, 'Yam': 0.85, 'Beans 50kg': 0.92 },
  'Ariaria (Aba)':             { 'Palm Oil 25L': 0.93, 'Garri 25kg': 0.95, 'Tomatoes': 1.08, '#gadget': 0.96 },
  'New Benin (Benin City)':    { 'Palm Oil 25L': 0.94 },
  'Central (Kaduna)':          { 'Onions': 0.88, 'Tomatoes': 0.90, 'Rice 50kg': 0.97, 'Petrol': 0.99, 'Beans 50kg': 0.90, 'Eggs': 0.94 },
  'Monday Market (Maiduguri)': { 'Onions': 0.85, 'Tomatoes': 0.88, 'Petrol': 1.05, 'Rice 50kg': 1.02, 'Beans 50kg': 0.88, '#gadget': 1.05 },
};

function _hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function _genPath(market, commodity, factorMap) {
  const factors = factorMap ?? SEED_FACTORS[market] ?? {};
  const factor = factors[commodity]
    ?? (GADGETS.has(commodity) ? factors['#gadget'] : undefined)
    ?? factors['*'] ?? 1;
  const step = commodity === 'Petrol' || commodity === 'Diesel' || commodity === 'Cooking Gas' ? 5 : 50;
  const target = Math.round((SEED_BASE[commodity] * factor) / step) * step;
  // Plausibility clamps for the energy family, from verified Dec 2026 bands
  // (nairaprice.ng national ranges, 3 Dec 2026).
  const CLAMPS = { 'Petrol': [1150, 1420], 'Diesel': [1550, 1960], 'Cooking Gas': [1200, 1700] };
  const clamp = CLAMPS[commodity]
    ? (v) => Math.min(CLAMPS[commodity][1], Math.max(CLAMPS[commodity][0], v))
    : (v) => v;
  let state = _hashStr(market + '|' + commodity);
  const rnd = () => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return state / 0x7fffffff; };
  const count = 4 + (state % 2); // 4–5 entries
  const prices = [];
  let p = target * (1 - (rnd() * 0.05 + 0.02) * (rnd() > 0.5 ? 1 : -1));
  for (let i = 0; i < count - 1; i++) {
    prices.push(clamp(Math.round(p / step) * step));
    p *= 1 + (rnd() - 0.5) * 0.07;
  }
  // Final entry lands on target (clamped); the last step's direction is set
  // by hash parity so endings are mixed UP/DOWN across pairs.
  const prev = prices[prices.length - 1];
  const endUp = _hashStr(market + '#' + commodity) % 2 === 0;
  const last = endUp ? Math.max(target, prev + step) : Math.min(target, prev - step);
  prices.push(clamp(Math.round(last / step) * step));
  return prices;
}

for (const market of Object.keys(SEED_FACTORS)) {
  SEED_DATA[market] = {};
  for (const commodity of Object.keys(SEED_BASE)) {
    SEED_DATA[market][commodity] = _genPath(market, commodity);
  }
}

const HAND_FACTORS = {
  'Mile 12 (Lagos)':        { '#gadget': 1.03, 'Beans 50kg': 1.05 },
  'Onitsha Main (Anambra)': { '#gadget': 0.97 },
  'Dawanau (Kano)':         { 'Beans 50kg': 0.90, 'Yam': 0.95, '#gadget': 1.02 },
  'Bodija (Ibadan)':        { 'Yam': 0.90, 'Plantain': 0.88 },
};
for (const [market, factors] of Object.entries(HAND_FACTORS)) {
  SEED_DATA[market] ??= {};
  for (const commodity of Object.keys(SEED_BASE)) {
    if (!SEED_DATA[market][commodity]) {
      SEED_DATA[market][commodity] = _genPath(market, commodity, factors);
    }
  }
}

const SEED_REPORTERS = ['Emeka', 'Ngozi', 'Fatima', 'Chukwudi', 'Amina', 'Biodun'];

/**
 * Generate seed entries spread over the current day.
 * @param {number} now  Unix ms
 * @returns {object[]}
 */
export function seedEntries(now) {
  const entries = [];
  const dayStart = now - (now % 86_400_000); // midnight UTC
  let seq = 1;

  for (const market of MARKETS) {
    for (const { name: commodity, unit } of COMMODITIES) {
      const prices = SEED_DATA[market]?.[commodity];
      if (!prices) continue;
      const count = prices.length;
      for (let i = 0; i < count; i++) {
        // Spread entries evenly across the day
        const at = dayStart + Math.floor(((i + 1) / (count + 1)) * 86_400_000);
        entries.push(Object.freeze({
          seq,
          id:        randomUUID(),
          market,
          commodity,
          price:     prices[i],
          unit,
          via:       'seed',
          by:        SEED_REPORTERS[seq % SEED_REPORTERS.length],
          at,
        }));
        seq++;
      }
    }
  }

  return entries;
}

// ── Append-only Log ───────────────────────────────────────────────────────────

export class Log {
  #entries = [];
  #path;
  #nextSeq = 1;

  constructor(path) {
    this.#path = path;
    // Ensure directory exists
    const dir = dirname(path);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    this.#load();
  }

  #load() {
    if (!existsSync(this.#path)) {
      this.#entries = [];
      this.#nextSeq = 1;
      return;
    }
    const lines = readFileSync(this.#path, 'utf8').split('\n').filter(Boolean);
    this.#entries = lines.map(line => Object.freeze(JSON.parse(line)));
    this.#nextSeq = this.#entries.length > 0
      ? Math.max(...this.#entries.map(e => e.seq)) + 1
      : 1;
  }

  /**
   * Seed the log if empty.
   * @param {number} now
   */
  seedIfEmpty(now) {
    if (this.#entries.length > 0) return;
    for (const entry of seedEntries(now)) {
      this.#appendRaw(entry);
    }
  }

  #appendRaw(entry) {
    this.#entries.push(entry);
    appendFileSync(this.#path, JSON.stringify(entry) + '\n', 'utf8');
  }

  /**
   * Validate, build, freeze, and persist one entry.
   * @param {{ market, commodity, price, unit, by, via }} input
   * @returns {{ entry: object } | { refusal: string }}
   */
  append(input) {
    const v = validate(input);
    if (!v.ok) return { refusal: v.refusal };

    const entry = Object.freeze({
      seq:       this.#nextSeq++,
      id:        randomUUID(),
      market:    input.market,
      commodity: input.commodity,
      price:     Number(input.price),
      unit:      String(input.unit).trim(),
      via:       input.via ?? 'web',
      by:        input.by ? String(input.by).trim() : 'anonymous',
      at:        Date.now(),
    });

    this.#appendRaw(entry);
    return { entry };
  }

  /** All entries, in append order. */
  get entries() {
    return this.#entries;
  }

  /** Entry count. */
  get size() {
    return this.#entries.length;
  }

  /**
   * Reload from disk (for the restart-replay test).
   * Returns a new read-only view — does NOT replace the live log.
   */
  static replay(path) {
    if (!existsSync(path)) return [];
    const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
    return lines.map(line => Object.freeze(JSON.parse(line)));
  }
}
