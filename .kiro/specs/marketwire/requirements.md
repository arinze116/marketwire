# MarketWire — Requirements

## Introduction
MarketWire is a single commodity price board for Nigerian markets that can be
reached through three mutually incompatible interfaces at once: a modern web
app, a 1980s-style telnet BBS, and the Model Context Protocol (MCP) for AI
agents. All three read and write ONE append-only price log. Kiroween 2026,
Frankenstein category: stitching incompatible technologies together.

**The invariant: there is exactly one append-only price log. Every interface
derives the board from that log with the same pure function. Three interfaces,
zero divergence — and that claim is property-tested, not asserted.**

## Glossary
- **Entry**: `{seq, id, market, commodity, price, unit, via, by, at}` — one
  price observation. `via` ∈ `web | telnet | mcp | seed`.
- **Board**: the latest entry per (market, commodity), derived, never stored.
- **Log**: the append-only sequence of entries. Entries are never edited or
  deleted; a correction is a new entry.

## Requirement 1 — One append-only log
1.1 WHEN any interface accepts a price THEN the system SHALL append exactly
one entry to the log with the next sequence number.
1.2 The system SHALL NOT provide any operation that edits or deletes an entry.
1.3 WHEN the system restarts THEN it SHALL rebuild all state by replaying the
log from disk (JSONL), and the derived board SHALL be identical to before.

## Requirement 2 — Validation with named refusals, identical on all interfaces
2.1 IF price is not a positive finite number THEN refuse with
`REFUSED: price must be a positive number`.
2.2 IF market is not in the market list THEN refuse with
`REFUSED: unknown market`.
2.3 IF commodity is not in the commodity list THEN refuse with
`REFUSED: unknown commodity`.
2.4 IF unit is empty THEN refuse with `REFUSED: unit is required`.
2.5 The same refusal text SHALL be returned by REST, telnet and MCP for the
same invalid input.

## Requirement 3 — Board derivation
3.1 The board SHALL be computed by a pure function `deriveBoard(entries)`:
for each (market, commodity) the entry with the greatest (at, seq).
3.2 No interface SHALL maintain its own copy of board state.

## Requirement 4 — REST API (web interface)
4.1 `GET /api/board` returns the derived board as JSON.
4.2 `GET /api/history?market=&commodity=` returns entries, newest first.
4.3 `POST /api/prices` `{market, commodity, price, unit, by}` appends an entry
with `via:"web"` and returns it, or a named refusal (HTTP 422).
4.4 `GET /api/markets` and `GET /api/commodities` return the lists.
4.5 CORS SHALL allow the Vercel web origin.
4.6 `GET /health` returns `{ok:true, entries:<count>}`.

## Requirement 5 — Telnet BBS interface
5.1 The server SHALL listen for raw TCP (telnet) sessions on port 2323.
5.2 On connect it SHALL present a BBS-style banner and menu:
`[B] Board  [M] Markets  [P] Post a price  [H] History  [Q] Quit`.
5.3 Posting SHALL prompt step-by-step (market number → commodity number →
price → unit → name) and confirm with the assigned sequence number.
5.4 Refusals on telnet SHALL use the identical named refusal text.
5.5 A session SHALL work with a plain TCP client (netcat) — no telnet
negotiation required.

## Requirement 6 — MCP interface
6.1 The server SHALL expose an MCP server (Streamable HTTP) at `/mcp`
implementing tools: `marketwire_board`, `marketwire_post_price`,
`marketwire_history`, `marketwire_markets`.
6.2 MCP reads SHALL return the same derived board as REST and telnet.
6.3 MCP refusals SHALL use the identical named refusal text.

## Requirement 7 — Web app
7.1 The web app (static, hosted on Vercel) SHALL render the live board
grouped by market, polling the API at least every 10 seconds.
7.2 Every board row SHALL show provenance: the `via` badge (WEB / TELNET /
MCP / SEED) and the reporter's name.
7.3 The web app SHALL provide a post-a-price form using the same validation
and surfacing named refusals inline.
7.4 The web app SHALL show a history view per (market, commodity).
7.5 The landing view SHALL explain the three interfaces and show a live
"wire feed" of the latest entries across all interfaces.

## Requirement 8 — Seed data
8.1 On first run with an empty log the system SHALL seed realistic entries
(`via:"seed"`) for at least 3 markets × 4 commodities, timestamps spread over
the current day, so the board is alive on first load.

## Requirement 9 — Equivalence testing
9.1 The test suite SHALL include a differential fuzz test: random valid and
invalid operations interleaved across simulated REST, telnet-protocol and
MCP-tool paths MUST produce identical boards and identical refusal texts.
9.2 Tests SHALL run with plain `node` and exit 0 on success.
