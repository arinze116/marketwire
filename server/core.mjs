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
  { name: 'Tomatoes',    unit: 'basket' },
  { name: 'Rice 50kg',   unit: 'bag'    },
  { name: 'Onions',      unit: 'bag'    },
  { name: 'Petrol',      unit: 'litre'  },
  { name: 'Garri 25kg',  unit: 'bag'    },
  { name: 'Palm Oil 25L',unit: 'keg'    },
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

const SEED_PRICES = {
  'Mile 12 (Lagos)': {
    'Tomatoes':     [4500, 5000, 4800],
    'Rice 50kg':    [85000, 87000, 86000],
    'Onions':       [22000, 23500, 21000],
    'Petrol':       [1150, 1200, 1175],
    'Garri 25kg':   [18000, 19500, 17500],
    'Palm Oil 25L': [42000, 44000, 43000],
  },
  'Onitsha Main (Anambra)': {
    'Tomatoes':     [4200, 4700, 4400],
    'Rice 50kg':    [84000, 86000, 85000],
    'Onions':       [20000, 22000, 21500],
    'Petrol':       [1140, 1190, 1160],
    'Garri 25kg':   [16500, 18000, 17000],
    'Palm Oil 25L': [40000, 42500, 41000],
  },
  'Dawanau (Kano)': {
    'Tomatoes':     [3800, 4200, 4000],
    'Rice 50kg':    [82000, 84000, 83500],
    'Onions':       [18000, 20000, 19000],
    'Petrol':       [1130, 1180, 1155],
    'Garri 25kg':   [17000, 18500, 17800],
    'Palm Oil 25L': [45000, 47000, 46000],
  },
  'Bodija (Ibadan)': {
    'Tomatoes':     [4300, 4800, 4600],
    'Rice 50kg':    [83000, 85000, 84500],
    'Onions':       [21000, 23000, 22000],
    'Petrol':       [1145, 1195, 1170],
    'Garri 25kg':   [17500, 19000, 18200],
    'Palm Oil 25L': [41000, 43500, 42000],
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
      const prices = SEED_PRICES[market]?.[commodity];
      if (!prices) continue;
      // 1–3 entries per pair, spread across the day
      const count = prices.length;
      for (let i = 0; i < count; i++) {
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
