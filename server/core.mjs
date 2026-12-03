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
// 24 pairs (4 markets × 6 commodities). Varied entry counts (4–6 per pair)
// so MOST ACTIVE is unambiguous. Price paths wander: some pairs end clearly
// UP vs their previous entry, some clearly DOWN, ensuring honest hero panels.
// All prices are plausible Dec 2026 NGN values.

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
