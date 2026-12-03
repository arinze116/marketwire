# MarketWire

**One append-only log. Three interfaces. Zero divergence.**

Nigerian commodity price board reachable simultaneously via a live web app,
a 1980s-style telnet BBS, and the Model Context Protocol (MCP) for AI agents.
Every interface reads and writes the same JSONL log. The board is derived only
by `deriveBoard()`. Validation lives only in `validate()`. Nothing is
duplicated — the invariant is property-tested, not asserted.

## Live deployment

| Interface | Address |
|-----------|---------|
| Web app   | <https://marketwire-web.vercel.app> *(placeholder, will be confirmed)* |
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
| `GET`  | `/api/history?market=&commodity=` | History for one pair, newest first |
| `GET`  | `/api/markets` | List of supported markets |
| `GET`  | `/api/commodities` | List of supported commodities |
| `POST` | `/api/prices` | Post a price (`{market,commodity,price,unit,by}`) |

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
  index.mjs     — HTTP server (REST + MCP mount) + Telnet server; owns the Log
  telnet.mjs    — BBS session state machine
  mcp.mjs       — McpServer + four marketwire_* tools
web/
  index.html    — Wire Room layout
  styles.css    — Design tokens, Wire Room theme
  app.js        — Live board, wire feed, post form, history drawer, polling
tests/
  equivalence.test.mjs — unit + differential fuzz tests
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

---

## Markets covered

| Market | Location |
|--------|----------|
| Mile 12 | Lagos |
| Onitsha Main | Anambra |
| Dawanau | Kano |
| Bodija | Ibadan |

**Commodities:** Tomatoes (basket), Rice 50kg (bag), Onions (bag),
Petrol (litre), Garri 25kg (bag), Palm Oil 25L (keg).

---

MIT License — Copyright © 2026 Arinze Christian
