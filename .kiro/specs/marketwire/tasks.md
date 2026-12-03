# MarketWire — Tasks

- [ ] 1. Project scaffold: package.json (type module, dep `@modelcontextprotocol/sdk`), .gitignore (node_modules, data/), Dockerfile.
- [ ] 2. `server/core.mjs`: MARKETS, COMMODITIES, validate() with the four named refusals, append-only Log class (JSONL load/replay/persist), pure deriveBoard(), history(), seedEntries().
- [ ] 3. Core unit tests in tests/equivalence.test.mjs: validation refusals, deriveBoard latest-wins incl. (at, seq) tie-break, replay-equals-live property.
- [ ] 4. `server/index.mjs` + REST routes: /health, /api/board, /api/history, /api/markets, /api/commodities, POST /api/prices (422 + refusal JSON), CORS for Vercel origin and *.
- [ ] 5. `server/telnet.mjs`: BBS banner/menu/session state machine on :2323; board view, markets view, post flow, history view; identical refusals; netcat-compatible.
- [ ] 6. `server/mcp.mjs`: McpServer with the four marketwire_* tools on Streamable HTTP at /mcp, wired to the same core instance.
- [ ] 7. Differential fuzz test: seeded RNG interleaving simulated REST calls, telnet-protocol calls (drive the session handler with a fake socket), and MCP tool handler calls — assert identical boards and identical refusal texts across paths; ≥300 operations.
- [ ] 8. `web/` app per root design.md: live board by market with via badges, wire feed, post form with inline refusals, history view, API base constant, 10s polling.
- [ ] 9. Seed-on-empty behaviour + restart replay check (script or test proving board identical after reload).
- [ ] 10. README.md: invariant headline, how to run (docker + local), how to connect via telnet and MCP (with example commands), test instructions, "How Kiro was used", file map. LICENSE (MIT).
- [ ] 11. Run `node tests/equivalence.test.mjs` until exit 0; run the server and smoke-test REST + telnet locally before finishing.
