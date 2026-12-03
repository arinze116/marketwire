/**
 * MarketWire — append-missing-seeds (maintenance tool, manager-written)
 *
 * The log seeds only when empty (seedIfEmpty). When the catalogue grows,
 * existing deployments keep their history and gain the new pairs by
 * APPENDING seed entries for pairs not already present — the log's native
 * operation. Nothing is rewritten or renumbered; new entries continue the
 * seq chain from the current maximum.
 *
 * Usage: node scripts/append-missing-seeds.mjs <path-to-log.jsonl>
 */
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { seedEntries } from '../server/core.mjs';

const path = process.argv[2];
if (!path) { console.error('usage: append-missing-seeds.mjs <log.jsonl>'); process.exit(1); }

const existing = existsSync(path)
  ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  : [];
const have = new Set(existing.map(e => `${e.market}|${e.commodity}`));
const maxSeq = existing.reduce((m, e) => Math.max(m, e.seq), 0);

const fresh = seedEntries(Date.now()).filter(e => !have.has(`${e.market}|${e.commodity}`));
let seq = maxSeq;
for (const e of fresh) {
  seq += 1;
  appendFileSync(path, JSON.stringify({ ...e, seq }) + '\n', 'utf8');
}
console.log(`append-missing-seeds: ${existing.length} existing, appended ${fresh.length}, total ${existing.length + fresh.length}`);
