/**
 * MarketWire — Server entry point
 * Starts HTTP (REST + MCP) on PORT and telnet BBS on TELNET_PORT.
 * Owns the single Log instance; all adapters receive it.
 */

import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { resolve } from 'node:path';

import { Log, MARKETS, COMMODITIES, COMMODITY_NAMES, deriveBoard, history } from './core.mjs';
import { handleSession } from './telnet.mjs';
import { createMcpHandler } from './mcp.mjs';

const PORT        = Number(process.env.PORT)        || 8787;
const TELNET_PORT = Number(process.env.TELNET_PORT) || 2323;
const LOG_PATH    = process.env.MARKETWIRE_LOG      || resolve('./data/log.jsonl');

// Vercel preview + production origins plus wildcard for local dev
const ALLOWED_ORIGINS = new Set([
  'https://marketwire.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:8787',
]);

// ── Single log instance ───────────────────────────────────────────────────────
const log = new Log(LOG_PATH);
log.seedIfEmpty(Date.now());

// ── MCP handler ───────────────────────────────────────────────────────────────
const mcp = createMcpHandler(log);

// ── CORS helper ───────────────────────────────────────────────────────────────
function setCors(req, res) {
  const origin = req.headers.origin;
  // Allow any localhost origin or the Vercel app; fall back to '*'
  const allow = (origin && (ALLOWED_ORIGINS.has(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin)))
    ? origin
    : '*';
  res.setHeader('Access-Control-Allow-Origin', allow);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

// ── JSON response helpers ─────────────────────────────────────────────────────
function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type':  'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end',  () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ── HTTP server ───────────────────────────────────────────────────────────────
const http = createHttpServer(async (req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;

  // ── MCP ──────────────────────────────────────────────────────────────────
  if (path === '/mcp') {
    try {
      await mcp.handleRequest(req, res);
    } catch (err) {
      console.error('[MCP error]', err);
      if (!res.headersSent) json(res, 500, { error: 'mcp error' });
    }
    return;
  }

  // ── Health ────────────────────────────────────────────────────────────────
  if (path === '/health' && req.method === 'GET') {
    json(res, 200, { ok: true, entries: log.size });
    return;
  }

  // ── Markets ───────────────────────────────────────────────────────────────
  if (path === '/api/markets' && req.method === 'GET') {
    json(res, 200, { markets: MARKETS });
    return;
  }

  // ── Commodities ───────────────────────────────────────────────────────────
  if (path === '/api/commodities' && req.method === 'GET') {
    json(res, 200, { commodities: COMMODITIES });
    return;
  }

  // ── Board ─────────────────────────────────────────────────────────────────
  if (path === '/api/board' && req.method === 'GET') {
    json(res, 200, { board: deriveBoard(log.entries) });
    return;
  }

  // ── History ───────────────────────────────────────────────────────────────
  if (path === '/api/history' && req.method === 'GET') {
    const market    = url.searchParams.get('market')    ?? '';
    const commodity = url.searchParams.get('commodity') ?? '';
    // When both filters are blank return the full log newest-first (wire feed).
    const entries = (market === '' && commodity === '')
      ? log.entries.slice().sort((a, b) => b.at - a.at || b.seq - a.seq)
      : history(log.entries, market, commodity);
    json(res, 200, { history: entries });
    return;
  }

  // ── Post a price ──────────────────────────────────────────────────────────
  if (path === '/api/prices' && req.method === 'POST') {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      json(res, 400, { error: 'invalid JSON' });
      return;
    }

    const result = log.append({ ...body, via: 'web' });
    if (result.refusal) {
      json(res, 422, { refusal: result.refusal });
      return;
    }
    json(res, 201, { entry: result.entry });
    return;
  }

  // ── 404 ───────────────────────────────────────────────────────────────────
  json(res, 404, { error: 'not found' });
});

// ── Telnet server ─────────────────────────────────────────────────────────────
const telnet = createNetServer(socket => {
  handleSession(socket, log);
});

// ── Start ─────────────────────────────────────────────────────────────────────
http.listen(PORT, () => {
  console.log(`[MarketWire] HTTP  → http://localhost:${PORT}`);
  console.log(`[MarketWire] MCP   → http://localhost:${PORT}/mcp`);
});

telnet.listen(TELNET_PORT, () => {
  console.log(`[MarketWire] Telnet → telnet localhost ${TELNET_PORT}`);
  console.log(`[MarketWire] Log    → ${LOG_PATH}`);
  console.log(`[MarketWire] Entries: ${log.size}`);
});

// Graceful shutdown
process.on('SIGTERM', () => { http.close(); telnet.close(); });
process.on('SIGINT',  () => { http.close(); telnet.close(); process.exit(0); });
