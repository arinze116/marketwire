# MarketWire — Design (source of truth for the web app)

Direction: **"The Wire Room."** A news-agency wire desk at night: teletype
paper, phosphor light, prices arriving as dispatches. The web UI should feel
like the modern descendant of the telnet BBS it shares a log with — same
machine, two eras, visibly one family.

## References
- AP/Reuters wire copy: datelines, timestamps, terse factual lines.
- Bloomberg terminal density, but warm: data first, chrome last.
- 1980s BBS menus: bracketed commands, rules and banners, monospace honesty.

## Layout
- Masthead: MARKETWIRE wordmark, live clock (Africa/Lagos), entry count,
  interface legend (WEB · TELNET · MCP).
- Wire Feed (left/main on desktop, top on mobile): latest entries as
  dispatches — time, market, commodity, price, via badge, reporter.
- Board (main): grouped by market; each commodity a ruled row: name, unit,
  latest price as oversized mono numeral, change arrow vs previous entry.
- Post a Price panel: market/commodity selects, price, unit, name; named
  refusals inline in ember.
- History: expandable per row — the full dispatch history for that pair.
- "Three doors" strip: how to connect via web, telnet (`telnet <host> 2323`)
  and MCP (`/mcp` endpoint), each with a copyable command.

## Tokens
- `--ink: #0A0C0A` (green-black), `--page: #10130F`, `--rule: #263026`
- `--paper: #E8EAD9` primary text (never pure white)
- `--dim: #9AA48E` secondary
- `--phosphor: #57E389` primary accent (live data, WEB badge)
- `--amber: #F2A93B` prices and MCP badge
- `--ember: #E4572E` refusals, decreases, TELNET badge may use `--paper` outline
- Radii: 6px. No shadows. Hairline rules everywhere; tables, not cards.

## Type
- Data/numerals: "IBM Plex Mono", ui-monospace fallback — tabular figures.
- Headings/UI: "Space Grotesk", system sans fallback.
- Masthead wordmark: Space Grotesk 700, letter-spaced uppercase.

## States & motion
- New dispatch animates in with a 200ms phosphor flash on its row (suppressed
  under prefers-reduced-motion).
- Stale indicator: if polling fails, masthead shows WIRE DOWN in ember.
- Focus: 2px phosphor outline. Targets ≥ 44px.
- Empty history: "No dispatches yet for this pair."
