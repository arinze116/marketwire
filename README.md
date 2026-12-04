# MarketWire

**Nigeria's real-time market price wire. One append-only log. Three interfaces. Zero divergence.**

Nigerian commodity price board reachable simultaneously via a live web app,
a 1980s-style telnet BBS, and the Model Context Protocol (MCP) for AI agents.
Every interface reads and writes the same JSONL log. The board is derived only
by `deriveBoard()`. Validation lives only in `validate()`. Nothing is
duplicated — the invariant is property-tested, not asserted.

## Live deployment

| Interface | Address |
|-----------|---------|
| Web app   | <https://marketwire-ng.vercel.app> |
| API + MCP | <https://node1.taild90918.ts.net> (MCP at `/mcp`) |
| Telnet BBS | `telnet 145.241.165.116 2323` |

```
            ┌──────────── telnet :2323  (BBS, any netcat client)
            │
 log.jsonl ─┤  core: validate · append · deriveBoard · history
 (append-   │
  only)     ├──────────── REST  :8787  (web app, curl, fetch)
            │
            └──────────── MCP   :8787/mcp  (AI agents)
```

---

## What's real vs simplified

| Feature | Status |
|---------|--------|
| Real-time push | **Real** — Server-Sent Events on `/api/stream`; every append from REST, telnet, or MCP broadcasts instantly to all connected web clients |
| FX signal (USD/NGN) | **Real** — polled from open.er-api.com every 10 minutes; shown in the ticker |
| Fuel signal (PMS/AGO/DPK/LPG) | **Real external data** — polled from nairaprice.ng every 30 minutes; nairaprice.ng is itself a crowdsourced aggregator, labelled SIGNAL in the UI to reflect that |
| Market prices | **Reporter-model** — seed data + live posts from humans through any interface; a reporter network is planned |

---

## Quick start

### Local (Node ≥ 18)

```bash
npm install
node server/index.mjs
```

Server starts on **HTTP :8787** and **Telnet :2323**.
The board is seeded with realistic December 2026 NGN prices on first run.

### Docker

```bash
docker build -t marketwire .
docker run -p 8787:8787 -p 2323:2323 -v $(pwd)/data:/app/data marketwire
```

---

## REST API

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/health` | `{ok:true, entries:<count>}` |
| `GET`  | `/api/board` | Current board (latest price per market/commodity) |
| `GET`  | `/api/history?market=&commodity=` | History for one pair, newest first; both blank → full log |
| `GET`  | `/api/markets` | List of supported markets |
| `GET`  | `/api/commodities` | List of supported commodities |
| `POST` | `/api/prices` | Post a price (`{market,commodity,price,unit,by}`) |
| `GET`  | `/api/stream` | Server-Sent Events — `ready` on connect, `entry` on every new price (all doors), heartbeat comment every 25 s |
| `GET`  | `/api/signals` | `{usd_ngn, updated_at, source, fuel:{pms, pms_range, ago, dpk, lpg, source, updated_at}}` — live USD→NGN rate (open.er-api.com) + national fuel prices (nairaprice.ng) |

**Post example:**
```bash
curl -s -X POST http://localhost:8787/api/prices \
  -H 'Content-Type: application/json' \
  -d '{"market":"Mile 12 (Lagos)","commodity":"Tomatoes","price":4800,"unit":"basket","by":"Emeka"}'
```

**Refusals (HTTP 422):**
```
REFUSED: price must be a positive number
REFUSED: unknown market
REFUSED: unknown commodity
REFUSED: unit is required
```

---

## Telnet BBS

```bash
telnet localhost 2323
# or
nc localhost 2323
```

You'll see a banner and menu:

```
  [B] Board      [M] Markets    [H] History
  [P] Post price [Q] Quit
```

Step through numbered prompts to post a price. Invalid input is refused with
the same named refusal strings as REST and MCP. No telnet negotiation needed —
plain TCP works.

---

## MCP (AI agents)

Streamable HTTP endpoint at `/mcp`. Use any MCP-compatible client.

**Tools:**

| Tool | Description |
|------|-------------|
| `marketwire_board` | Get the current price board |
| `marketwire_post_price` | Post a price (`market, commodity, price, unit, by?`) |
| `marketwire_history` | History for a market/commodity pair |
| `marketwire_markets` | List markets and commodities |

**Example — Claude Desktop `mcp.json`:**
```json
{
  "mcpServers": {
    "marketwire": {
      "url": "http://localhost:8787/mcp"
    }
  }
}
```

**Example — curl MCP call:**
```bash
curl -s -X POST http://localhost:8787/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"marketwire_board","arguments":{}}}'
```

---

## Tests

```bash
node tests/equivalence.test.mjs
```

No test framework. Plain `node`. Exits 0 on success.

**What it tests:**
- `validate()` — all four named refusals, all edge cases
- `deriveBoard()` — latest-wins, `(at, seq)` tie-break, purity
- `Log` — append, replay, restart-identical board
- Seed data — coverage, no double-seeding
- Telnet session — banner, board, markets, post, bad price recovery, quit
- MCP tool handlers — board, post, bad market/price refusals, history
- Differential fuzz — 300 operations × 3 adapters (900 total): random valid and
  invalid inputs interleaved; asserts identical refusal texts and board
  equivalence between live log and JSONL replay

---

## File map

```
server/
  core.mjs      — MARKETS, COMMODITIES, validate(), Log, deriveBoard(), history(), seedEntries()
  index.mjs     — HTTP server (REST + SSE + MCP mount) + Telnet server; owns the Log; SSE broker
  telnet.mjs    — BBS session state machine
  mcp.mjs       — McpServer + four marketwire_* tools
  fx.mjs        — USD/NGN FX polling service (open.er-api.com)
  fuel.mjs      — Fuel price polling service (nairaprice.ng)
web/
  index.html    — Wire Room layout (v3)
  styles.css    — Design tokens, Night Exchange theme (v3)
  app.js        — Live board, real-time SSE feed, FX ticker, post form, history drawer
tests/
  equivalence.test.mjs — unit + differential fuzz + SSE stream integration tests
data/
  log.jsonl     — append-only price log (created at runtime)
Dockerfile
package.json
README.md
LICENSE        — MIT © 2026 Arinze Christian
```

---

## How Kiro was used

Kiro was used to implement the entire MarketWire system from spec to running
code in one session. The `.kiro/specs/` directory held the requirements,
technical design, and task list. The `.kiro/steering/` files enforced the
product invariants (one log, named refusals, no adapter-local state) and the
technical constraints (Node.js modules only, no framework, `@modelcontextprotocol/sdk`
only dependency). Kiro read all spec files before writing a single line,
implemented every task in dependency order, ran the test suite to exit 0, then
performed a live smoke test of REST, telnet, and MCP before finishing.
Subsequent iterations (design v2/v3, real-time streaming, live signals) were
also built by Kiro CLI from manager-written briefs against the same specs and
steering. Disclosed exceptions, all after Kiro's free-tier monthly usage
limit was reached on 3 Dec 2026: (1) fuel-signal maintenance in
`server/fuel.mjs` (label-anchored extraction with plausibility bands, after
a bare number hunt mistook a prose year for a price; later, an LPG source —
nairaprice.ng lists cooking gas as N/A, so LPG now reads the depot median
from the petroleumprice.ng depot tables via a public monitor); (2) a
seed-data generator in `server/core.mjs` expanding the board from 4 markets
to 12 (data seeding only — the log, derive and validation logic is
untouched); (3) the frontend design layer in `web/` (mobile app shell,
typography system, and the gallery composition), written by the project
manager to the user's direction and verified live; (4) an MCP session fix in
`server/mcp.mjs` (4 Dec 2026): the handler shared one McpServer across
requests, so every real MCP client session failed after the handshake with
"Already connected to a transport" — the server is now built fresh per
request, and a real client session (scripts/mcp-smoke-test.mjs) passes
end-to-end against production. The backend system —
core, doors, streaming, signals, tests — is Kiro's work.

---

## Markets covered

| Market | Location |
|--------|----------|
| Mile 12 | Lagos |
| Onitsha Main | Anambra |
| Dawanau | Kano |
| Bodija | Ibadan |
| Ogbete Main | Enugu |
| Mile 1 | Port Harcourt (Rivers) |
| Wuse | Abuja (FCT) |
| Terminus | Jos (Plateau) |
| Ariaria | Aba (Abia) |
| New Benin | Benin City (Edo) |
| Central | Kaduna |
| Monday Market | Maiduguri (Borno) |

**Commodities:** Tomatoes (basket), Rice 50kg (bag), Onions (bag),
Petrol (litre), Garri 25kg (bag), Palm Oil 25L (keg), Diesel (litre),
Cooking Gas (kg).

---

MIT License — Copyright © 2026 Arinze Christian
