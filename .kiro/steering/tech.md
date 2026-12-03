# Tech steering — MarketWire

- Node.js >= 18, ES modules. No web framework; `node:http` and `node:net`.
- Only runtime dependency: `@modelcontextprotocol/sdk`.
- Tests run with plain `node` (no framework): `node tests/equivalence.test.mjs`.
- Persistence is a JSONL file (path from env `MARKETWIRE_LOG`, default
  `./data/log.jsonl`). No database.
- Ports from env: `PORT` (HTTP, default 8787), `TELNET_PORT` (default 2323).
- Amounts are NGN numbers; never use floats for sequence numbers; validate
  price with Number.isFinite and > 0.
- All adapter code calls core functions; duplicating validation or board
  logic in an adapter is a defect.
