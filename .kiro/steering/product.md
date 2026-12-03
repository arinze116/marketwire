# Product steering — MarketWire

Audience: Nigerian market traders, journalists, researchers and AI agents who
need current commodity prices. Interfaces must serve a person on a flagship
phone, a person on a battered laptop with only a terminal, and a machine.

Principles:
- One source of truth: the append-only log. Never a second copy of state.
- Refusals are named, identical everywhere, and never silent.
- Provenance is a feature: every price shows which interface and who reported it.
- The board must be alive on first load (seed data) — a judge's first 30
  seconds decide everything.
- Plain text is a first-class interface, not a fallback.
