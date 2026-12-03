# MarketWire — Technical Design

## Architecture
One Node.js (>=18) process, three adapters, one core. No framework for HTTP
(`node:http`) or telnet (`node:net`). Only dependency: `@modelcontextprotocol/sdk`
for the MCP server. The web app is dependency-free static HTML/CSS/JS in `web/`,
deployed separately to Vercel, talking to the API over HTTPS.

```
            ┌──────────── telnet :2323 (node:net BBS)
            │
 log.jsonl ─┤  core: append() / deriveBoard() / validate()
 (append-   │
  only)     ├──────────── REST  :8787 (node:http) ── web app (Vercel)
            │
            └──────────── MCP   :8787/mcp (Streamable HTTP)
```

## Files
- `server/core.mjs` — the log: load/replay JSONL, `append(entry)`,
  `validate(input)` returning `{ok}` or `{refusal}`, pure `deriveBoard(entries)`,
  `history(entries, market, commodity)`, MARKETS and COMMODITIES constants,
  `seedEntries(now)`.
- `server/index.mjs` — starts HTTP (REST + MCP) and telnet servers; owns the
  single in-memory entry list; every adapter calls the same core functions.
- `server/telnet.mjs` — BBS session state machine over a socket.
- `server/mcp.mjs` — MCP server wiring the four tools to the core.
- `web/index.html`, `web/styles.css`, `web/app.js` — the wire-room web app.
  API base URL is a single constant at the top of `app.js`.
- `tests/equivalence.test.mjs` — unit + differential fuzz tests, plain node.
- `Dockerfile` — node:22-alpine, exposes 8787 + 2323, volume for log.jsonl.
- `README.md`, `LICENSE` (MIT, © 2026 Arinze Christian).

## Core rules
- `validate()` is the ONLY validation path; adapters never re-implement it.
- Refusal strings (exact): `REFUSED: price must be a positive number`,
  `REFUSED: unknown market`, `REFUSED: unknown commodity`,
  `REFUSED: unit is required`.
- `deriveBoard` is pure and is the ONLY way any adapter obtains board state.
- Sequence numbers are assigned by the core at append time, monotonically.
- Entries are frozen objects; the log array is append-only in code as well.

## Markets and commodities (seed domain)
Markets: `Mile 12 (Lagos)`, `Onitsha Main (Anambra)`, `Dawanau (Kano)`,
`Bodija (Ibadan)`.
Commodities (with default unit): `Tomatoes` (basket), `Rice 50kg` (bag),
`Onions` (bag), `Petrol` (litre), `Garri 25kg` (bag), `Palm Oil 25L` (keg).
Seed prices should be plausible December 2026 NGN values with variance.

## Telnet BBS design
Line-oriented. Banner in ASCII with the MarketWire name. Menu loop.
Numbered selection lists for markets/commodities. All output plain text,
CRLF line endings. Prompt flows must tolerate empty/garbage input by
re-prompting or refusing with the named refusal where applicable.

## MCP design
Use `@modelcontextprotocol/sdk` McpServer + StreamableHTTPServerTransport,
stateless mode, mounted at `/mcp` on the same HTTP server. Tool results are
JSON text content. `marketwire_post_price` maps arguments through
`core.validate` + `core.append` with `via:"mcp"`.

## Web design
See project-root `design.md` ("Wire Room"). Live board grouped by market,
provenance badges, wire feed, post form, history drawer. Poll every 10s.
