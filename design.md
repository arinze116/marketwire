# MarketWire — Design v2 (supersedes v1; the concept is the composition)

## The concept: "The Night Exchange"
A financial broadsheet printed by a telegraph machine at midnight. Not a
dashboard, not a data table — a **front page**. The drama comes from editorial
composition: an oversized masthead, a live ticker, one hero story (the
biggest mover), and dense market panels below the fold. The telnet BBS is the
paper's archive room; the web page is its front page. Same ink, different
century — that contrast IS the Frankenstein story, told visually.

## References (copy these moves, not their colours)
- **Newspaper front pages (NYT/FT):** a masthead with rules above and below,
  a dateline, columns separated by hairlines, one dominant headline element,
  everything else visibly subordinate.
- **Bloomberg / FT market pages:** mover panels with big numerals and
  sparklines; data density organised by strict column rhythm.
- **Teletype rolls:** the feed as a continuous printed strip with timestamps
  in the gutter — but typeset, not raw.

## Composition (desktop, in order)
1. **Ticker tape** — a 36px black strip, top, scrolling the latest price per
   pair ("MILE 12 · TOMATOES ₦4,800 ▲150 ·") in phosphor mono. Pauses on
   hover; static under prefers-reduced-motion.
2. **Masthead** — MARKETWIRE in Space Grotesk 800, ~64px, letterspaced,
   centred; above it a hairline, below it a double rule. Dateline row:
   "LAGOS · <day, date> · <live WAT clock>" left, "72 DISPATCHES FILED" right,
   "THREE DOORS · ONE LOG" centred — small caps mono.
3. **Hero row (the story)** — three panels: BIGGEST RISER, BIGGEST FALLER,
   MOST ACTIVE PAIR. Each: small-cap label, pair name in Fraunces italic
   ~28px, price as a huge mono numeral (~44px), delta chip, and an SVG
   sparkline of that pair's history (phosphor stroke, faint area fill).
4. **The Board** — market panels in a 2-column grid. Each panel: header band
   (market name, small caps, phosphor; entry count right). Rows: commodity
   (Space Grotesk 500), a **range bar** (thin track showing where the latest
   price sits within that pair's historical range, amber fill), price
   (mono, amber, ~20px), delta chip (▲/▼ + amount, phosphor/ember), via
   badge + reporter (dim, right). Rows are 44px, hairline-separated.
5. **Right rail / below: The Wire** — the feed as teletype dispatches:
   timestamp gutter (mono, dim), dispatch text, via badge; new dispatches
   flash phosphor once. On desktop the Wire is a right column beside the
   Board (board 2fr, wire 1fr); on mobile it stacks after the hero.
6. **Post a Price — the Dispatch Slip** — a distinct surface (page token,
   dashed perforation border top), styled like a form torn from the paper:
   labels small caps, inputs as ruled blanks, TRANSMIT PRICE as a solid
   phosphor block button. Refusals in ember mono, inline.
7. **Three Doors footer** — three columns numbered 01 02 03 in Fraunces,
   each with its command in a copyable mono block.

Mobile: ticker, masthead (36px), hero stacked, board single column, wire,
slip, doors. Nothing horizontal-scrolls.

## Tokens (evolved from v1)
- `--ink #070907` page edge, `--page #0D100C` paper, `--panel #12160F`
  panel surface, `--rule #263026`, `--rule-strong #3A4A38`
- `--paper #E9EBDA` text, `--dim #9AA48E`
- `--phosphor #57E389` live/positive, `--amber #F2A93B` prices,
  `--ember #E4572E` negative/refusals
- Radii 6px (panels), 3px (chips). No shadows; depth from tonal surfaces and
  rules only. Double rules under masthead: 3px + 1px.

## Type
- Display: "Space Grotesk" 700/800. Editorial accents: "Fraunces" italic.
- Data: "IBM Plex Mono", tabular figures. Small caps labels: mono, 11px,
  letter-spacing .12em, dim.

## Motion
- Ticker scroll 40s linear loop. New-dispatch flash 600ms. Panel hover:
  border brightens to rule-strong. All motion off under reduced-motion.

## Quality bar
This page competes in a design-scored hackathon. If a section looks like a
default table or an admin panel, it is not finished. Every number a judge
sees in the first viewport must be composed: masthead, hero numeral,
sparkline, ticker — all visible without scrolling on a 1280×800 screen.

## v3 polish amendments (benchmarked against DesignCode 5 and Kinetix, 2026-12-03)
The v2 composition stands. v3 is a finish pass — same structure, higher craft:
1. **Air.** Section spacing roughly doubles: masthead-to-hero gap, hero-to-board
   gap, and panel padding all increase. Sections read as moments, not one
   continuous grid. Board grid gap up to ~20px.
2. **Depth instead of hairline fatigue.** Panels: radius 14px, background
   `--panel`, and a soft shadow (0 12px 32px rgba(0,0,0,.35)). Hairlines remain
   only INSIDE panels between rows. A faint radial phosphor glow sits behind
   the hero row (pseudo-element, 8% opacity, blurred).
3. **One inverted element.** The BIGGEST RISER hero panel is inverted: solid
   phosphor background, ink text, ink sparkline. The other two hero panels
   stay dark. Exactly one inversion on the page.
4. **Type scale discipline.** Hero numerals grow (~56px); board prices shrink
   slightly (~19px) so the hierarchy is unambiguous. Labels stay 11px
   letterspaced. Nothing between hero and board competes at hero weight.
5. **Accent rationing.** Phosphor is reserved for: live signals (ticker
   deltas up, live dot, the inverted riser panel, sparklines). Amber remains
   prices only. Ember remains falls/refusals only. Chrome (borders, labels,
   badges) goes neutral dim/paper.
6. **The closing stamp.** Above the Three Doors footer, a giant cropped
   MARKETWIRE wordmark in dark green (`--rule` tonal), letters ~18vw,
   bleeding off the bottom edge of its band — the page ends as a poster.
7. **Live clock accent.** The masthead clock gets a small phosphor dot before
   it (the only decorative dot). Add a "Pause motion" toggle in the footer
   that stops the ticker and flashes (honours reduced-motion manually too).

## Real-time

The `/api/stream` SSE endpoint drives the wire feed flash. Every new price entry
appended through any door (REST, telnet, MCP) is broadcast as an `event: entry`
message to all connected clients. The browser inserts the dispatch at the top of
the Wire rail with a 600ms phosphor flash, then debounces a board + hero
re-render (300ms). On stream error the app falls back to 10s polling.

The ticker's first two items are external signals (USD/NGN from open.er-api.com,
national petrol from nairaprice.ng), labelled SIGNAL. Neither enters the log.

## Mobile composition (added 2026-12-03, user rule: desktop and mobile are designed separately)
Desktop is designed first and completely; mobile is then composed on its own
terms — never a thoughtless single-column stack. Mobile decisions:
- **Hero panels become compact market cards**: content-driven height (no
  desktop voids), price at 2.3rem, sparkline a slim 30px band, tight internal
  rhythm (label → pair → price → delta → spark). The riser keeps its inversion.
- **Fuel strip is a 2×2 grid** with the source line full-width beneath.
- **Board rows keep their structure** (it is already a list) but with mobile
  padding, 1.05rem prices and 44px-class tap comfort; panels go full-bleed
  to the page padding.
- **Form is thumb-first**: 16px inputs (no iOS zoom), full-width 52px submit.
- **Masthead compresses**: wordmark ~11.5vw, meta centred, clock/badges one row.
- Doors stack with reduced padding; command blocks scroll horizontally
  rather than wrap. Closing stamp scales to 24vw.
- A second breakpoint at 480px tightens prices/type for small phones.

## Mobile app shell (added 2026-12-03, second user correction)
The stacked layout was still a document. Mobile is an APP SHELL: a fixed
bottom tab bar (Board / Wire / Post / Doors) with one view visible at a time
(body[data-tab] switching in app.js, CSS-gated to ≤860px; desktop untouched).
Features are one tap away at all times — scrolling is for content within a
view, never for navigation. Movers are a horizontal snap carousel (86% cards,
next card peeking). Tab bar: blurred panel glass, phosphor active state,
safe-area padding. Verified by per-tab screenshots with live data.

## Typography discipline (2026-12-03, user rules — see AGENTS.md)
Inter for body/data (tabular figures for prices), Space Grotesk for every
heading. Weights 400/500 only. No italics in headings, no badges or chips —
provenance and deltas are plain coloured text. Display type uses tight
letter-spacing (-0.01em) and line-height 1; headings wrap balanced. Card
titles 16px, section headings 20px, labels 11px. Sections breathe (2.75rem+).
The pause-motion button was removed as an extra button; reduced-motion is
still honoured via the OS media query in CSS.

## Bencho composition (2026-12-03, user-directed, supersedes layout above)
The page now uses bencho.dev's exact composition with MarketWire's own
cards: slim nav (logo, text tabs, search pill with ⌘K, live count, white
pill CTA; nav sides fade on scroll leaving the search floating), a centred
hero (cross-fading live-fact badge, 46px H1, grey sub with white key
phrases, white pill, wandering fake cursor with a blue typing bubble), a
filter-chip row with a sort control, then a masonry gallery (CSS columns,
2 → 3 at ≥1280px) arranging OUR cards: the three movers (riser is the
white card), the Fuel Watch card, the 12 market panels and the Wire as a
tall card. Search filters panels live; sort reorders them. Mobile keeps
the same design with the floating glass bottom navigation and tab views.
This frontend layer is manager-built (Kiro capped) and disclosed in the
README; the backend remains Kiro's.
