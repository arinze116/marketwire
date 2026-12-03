/**
 * MarketWire — The Night Exchange (design v3, real-time edition)
 * Real-time: EventSource on /api/stream pushes new entries instantly.
 * Fallback: 10s polling if EventSource errors or is unavailable.
 * FX: USD/NGN rate from /api/signals shown as first ticker item.
 */

// ── API base ──────────────────────────────────────────────────────────────────
const API_BASE = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ? `${window.location.protocol}//${window.location.hostname}:8787`
  : 'https://node1.taild90918.ts.net';

// ── State ─────────────────────────────────────────────────────────────────────
let markets     = [];
let commodities = [];
let lastFeed    = [];
let seenSeqs    = new Set();
let usdNgn      = null;    // FX rate, null until first fetch
let fuelPms     = null;    // Petrol signal price, null until first fetch
let usePolling  = false;   // set true if EventSource fails

const $ = id => document.getElementById(id);

// ── Formatting ────────────────────────────────────────────────────────────────
function fmtPrice(n) {
  return Number(n).toLocaleString('en-NG', { maximumFractionDigits: 0 });
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('en-NG', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

function fmtDateTime(ts) {
  return new Date(ts).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

// ── Clock ─────────────────────────────────────────────────────────────────────
function tickClock() {
  $('clock').textContent = new Date().toLocaleTimeString('en-NG', {
    timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }) + ' WAT';
}
setInterval(tickClock, 1000);
tickClock();

// Set dateline date once — "THURSDAY, 3 DECEMBER 2026"
$('datelineFull').textContent = new Date().toLocaleDateString('en-NG', {
  timeZone: 'Africa/Lagos',
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).toUpperCase();

// ── Wire status ───────────────────────────────────────────────────────────────
function setWireStatus(down) {
  $('wireStatus').textContent = down ? 'WIRE DOWN' : '';
}

// ── Fetch helpers ─────────────────────────────────────────────────────────────
async function apiFetch(path, opts) {
  return fetch(API_BASE + path, opts);
}

// ── Load meta (once) ──────────────────────────────────────────────────────────
async function loadMeta() {
  const [mRes, cRes] = await Promise.all([
    apiFetch('/api/markets'),
    apiFetch('/api/commodities'),
  ]);
  const { markets: mList }    = await mRes.json();
  const { commodities: cList } = await cRes.json();
  markets     = mList    ?? [];
  commodities = cList    ?? [];

  const mSel = $('fMarket');
  const cSel = $('fCommodity');
  for (const m of markets) {
    const opt = document.createElement('option');
    opt.value = opt.textContent = m;
    mSel.appendChild(opt);
  }
  for (const c of commodities) {
    const name = typeof c === 'string' ? c : c.name;
    const unit = typeof c === 'object' ? c.unit : '';
    const opt  = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    opt.dataset.unit = unit;
    cSel.appendChild(opt);
  }

  cSel.addEventListener('change', () => {
    const sel = cSel.selectedOptions[0];
    if (sel?.dataset.unit) $('fUnit').value = sel.dataset.unit;
  });

  // Footer MCP URL is static in HTML; web URL can be updated
  $('webUrl').textContent = window.location.href;
}

// ── Poll ─────────────────────────────────────────────────────────────────────
// Two-phase: the board (53KB) renders panels immediately; the full history
// (needed for ranges, movers, sparklines, feed) loads after first paint and
// is only refetched when the entry count actually changes.
let lastCount = -1;
let cachedHistory = [];
let activeQuery = '';
async function poll() {
  try {
    const [bRes, hRes] = await Promise.all([
      apiFetch('/api/board'),
      apiFetch('/health'),
    ]);
    if (!bRes.ok) throw new Error('board');
    const { board }          = await bRes.json();
    const { entries: count } = await hRes.json();

    setWireStatus(false);
    setSnapshotNote(null);
    $('entryCount').textContent = count;
    lastBoard = board;

    renderBoard(board, cachedHistory);
    renderTicker(board, cachedHistory);
    renderHero(cachedHistory);
    renderFeed(cachedHistory);

    if (count !== lastCount) {
      const fRes = await apiFetch('/api/history');
      if (fRes.ok) {
        const { history: allEntries } = await fRes.json();
        lastCount = count;
        cachedHistory = allEntries;
        renderTicker(board, allEntries);
        renderHero(allEntries);
        renderBoard(board, allEntries);
        renderFeed(allEntries);
        saveSnapshot();
      }
    }
  } catch {
    setWireStatus(true);
    if (lastBoard.length) {
      setSnapshotNote('Connection lost — showing the last known prices. They will refresh the moment you are back online.');
    }
  }
}

// ── Per-pair helpers ──────────────────────────────────────────────────────────

/** Group allEntries (newest-first) into a Map keyed by "market|commodity",
 *  each value an array sorted oldest→newest. */
function buildPairMap(allEntries) {
  const map = new Map();
  // allEntries is newest-first; iterate reverse to get ascending
  for (let i = allEntries.length - 1; i >= 0; i--) {
    const e   = allEntries[i];
    const key = `${e.market}|${e.commodity}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  }
  return map;
}

/** For a pair's ascending history, return { prev, curr, delta, pct }. */
function pairDelta(arr) {
  if (arr.length < 2) return { prev: null, curr: arr[arr.length - 1]?.price ?? 0, delta: 0, pct: 0 };
  const curr = arr[arr.length - 1].price;
  const prev = arr[arr.length - 2].price;
  const delta = curr - prev;
  const pct   = prev !== 0 ? (delta / prev) * 100 : 0;
  return { prev, curr, delta, pct };
}

// ── ① TICKER ─────────────────────────────────────────────────────────────────
function renderTicker(board, allEntries) {
  if (!board || board.length === 0) return;

  const pairMap = buildPairMap(allEntries);

  // FX item — permanent first segment when rate is available
  const fxSegment = usdNgn
    ? `<span class="ticker-sep">◈</span> `
      + `<span>USD/NGN</span> `
      + `<span class="ticker-price"> ₦${fmtPrice(usdNgn)}</span> `
    : '';

  // Petrol signal item
  const pmsSegment = fuelPms
    ? `<span class="ticker-sep">◈</span> `
      + `<span>PETROL SIGNAL</span> `
      + `<span class="ticker-price"> ₦${fmtPrice(fuelPms)}/L</span> `
    : '';

  const pairSegments = board.map(e => {
    const key = `${e.market}|${e.commodity}`;
    const arr  = pairMap.get(key) ?? [e];
    const { delta } = pairDelta(arr);
    const arrow  = delta > 0 ? '▲' : delta < 0 ? '▼' : '·';
    const cls    = delta > 0 ? 'ticker-up' : delta < 0 ? 'ticker-down' : '';
    const market = e.market.replace(/ \(.*\)$/, '').toUpperCase();
    const dStr   = delta !== 0
      ? ` <span class="${cls}">${arrow}${fmtPrice(Math.abs(delta))}</span>`
      : ` <span class="ticker-sep">${arrow}</span>`;
    return `<span class="ticker-sep">·</span> `
         + `<span>${market}</span> `
         + `<span class="ticker-sep">·</span> `
         + `<span>${e.commodity.toUpperCase()}</span> `
         + `<span class="ticker-price"> ₦${fmtPrice(e.price)}</span>`
         + dStr
         + ` `;
  }).join('');

  const segments = fxSegment + pmsSegment + pairSegments;
  $('tickerInner').innerHTML = segments;
  $('tickerClone').innerHTML = segments;
}

// ── ③ HERO ROW ────────────────────────────────────────────────────────────────
function renderHero(allEntries) {
  if (!allEntries || allEntries.length === 0) return;

  const pairMap = buildPairMap(allEntries);

  let bigRiser  = null, riserPct  = -Infinity;
  let bigFaller = null, fallerPct = Infinity;
  let mostActive = null, activeCount = 0;

  for (const [key, arr] of pairMap) {
    const { delta, pct } = pairDelta(arr);
    if (arr.length > activeCount) { activeCount = arr.length; mostActive = key; }
    if (delta > 0 && pct > riserPct)  { riserPct  = pct;  bigRiser  = key; }
    if (delta < 0 && pct < fallerPct) { fallerPct = pct;  bigFaller = key; }
  }

  // Fallback: if no changes yet, use first pair for all slots
  const fallback = pairMap.keys().next().value;
  if (!bigRiser)   bigRiser   = fallback;
  if (!bigFaller)  bigFaller  = fallback;
  if (!mostActive) mostActive = fallback;

  fillHeroPanel('Riser',  pairMap.get(bigRiser)  ?? []);
  fillHeroPanel('Faller', pairMap.get(bigFaller) ?? []);
  fillHeroPanel('Active', pairMap.get(mostActive) ?? []);
}

function fillHeroPanel(slot, arr) {
  if (!arr.length) return;
  const e      = arr[arr.length - 1];
  const { delta, pct } = pairDelta(arr);

  const marketShort = e.market.replace(/ \(.*\)$/, '');
  $(`hero${slot}Pair`).textContent  = `${e.commodity} · ${marketShort}`;
  $(`hero${slot}Price`).textContent = `₦${fmtPrice(e.price)}`;

  const dEl = $(`hero${slot}Delta`);
  if (delta > 0) {
    dEl.textContent = `▲ ₦${fmtPrice(delta)} (+${pct.toFixed(1)}%)`;
    dEl.className   = 'hero-delta up';
  } else if (delta < 0) {
    dEl.textContent = `▼ ₦${fmtPrice(Math.abs(delta))} (${pct.toFixed(1)}%)`;
    dEl.className   = 'hero-delta down';
  } else {
    dEl.textContent = arr.length > 1 ? '— no change' : '— first dispatch';
    dEl.className   = 'hero-delta flat';
  }

  const panelId = { Riser: 'heroBigRiser', Faller: 'heroBigFaller', Active: 'heroMostActive' }[slot];
  $(panelId)?.classList.toggle('is-down', delta < 0);

  drawSparkline($(`hero${slot}Sparkline`), arr);
}

// ── SVG sparkline ─────────────────────────────────────────────────────────────
function drawSparkline(svgEl, arr) {
  if (!arr || arr.length < 2) { svgEl.innerHTML = ''; return; }

  const W = 120, H = 36, PAD = 2;
  const prices = arr.map(e => e.price);
  const minP   = Math.min(...prices);
  const maxP   = Math.max(...prices);
  const range  = maxP - minP || 1;

  const toX = i  => PAD + (i / (prices.length - 1)) * (W - PAD * 2);
  const toY = p  => PAD + (1 - (p - minP) / range) * (H - PAD * 2);

  const pts  = prices.map((p, i) => `${toX(i)},${toY(p)}`).join(' ');
  const last = prices.length - 1;

  const linePath = `M ${prices.map((p, i) => `${toX(i)} ${toY(p)}`).join(' L ')}`;
  const areaPath = `${linePath} L ${toX(last)} ${H} L ${toX(0)} ${H} Z`;

  svgEl.innerHTML = `
    <path class="spark-area"   d="${areaPath}"/>
    <path class="spark-stroke" d="${linePath}"/>
  `;
}

// ── ④ BOARD ───────────────────────────────────────────────────────────────────
function renderFilterChips(markets) {
  const bar = $('filterBar');
  if (!bar) return;
  if (bar.childElementCount > 0 && bar.dataset.count === String(markets.length)) return;
  bar.innerHTML = '';
  bar.dataset.count = String(markets.length);
  window.__applyMarketFilter = value => {
    let visible = 0;
    document.querySelectorAll('.market-panel').forEach(pn => {
      const show = value === 'all' || pn.dataset.market === value;
      pn.style.display = show ? '' : 'none';
      if (show) visible++;
    });
    const nr = $('noResults');
    if (nr) nr.hidden = visible !== 0;
  };
  const mk = (label, value) => {
    const b = document.createElement('button');
    b.className = 'chip' + (value === 'all' ? ' is-active' : '');
    b.textContent = label;
    b.dataset.market = value;
    b.addEventListener('click', () => {
      bar.querySelectorAll('.chip').forEach(c => c.classList.toggle('is-active', c === b));
      const q = $('searchInput');
      if (q) q.value = '';
      window.__applyMarketFilter(value);
    });
    return b;
  };
  bar.appendChild(mk('All markets', 'all'));
  for (const m of markets) bar.appendChild(mk(m.replace(/ \(.*\)$/, ''), m));
}

function renderBoard(board, allEntries) {
  const grid = $('boardGrid');
  if (!board || board.length === 0) {
    grid.innerHTML = '<div class="board-loading">No prices yet.</div>';
    return;
  }

  const pairMap = buildPairMap(allEntries);

  // Build range maps: for each pair track historical min/max
  const rangeMap = new Map();
  for (const [key, arr] of pairMap) {
    const prices = arr.map(e => e.price);
    rangeMap.set(key, { min: Math.min(...prices), max: Math.max(...prices) });
  }

  // Group board rows by market
  const grouped = new Map();
  for (const e of board) {
    if (!grouped.has(e.market)) grouped.set(e.market, []);
    grouped.get(e.market).push(e);
  }

  // Preserve scroll
  const scrollTop = grid.parentElement?.scrollTop ?? 0;
  grid.innerHTML = '';

  const commOrder = commodities.map(c => typeof c === 'string' ? c : c.name);

  const marketList = markets.length ? markets : [...grouped.keys()];
  for (const market of marketList) {
    const rows = grouped.get(market);
    if (!rows || rows.length === 0) continue;

    rows.sort((a, b) => commOrder.indexOf(a.commodity) - commOrder.indexOf(b.commodity));

    const panel = document.createElement('div');
    panel.className = 'market-panel';
    panel.dataset.market = market;
    panel.dataset.idx = markets.indexOf(market);

    // Header
    const hdr = document.createElement('div');
    hdr.className = 'market-panel-header';
    const shortName = market.replace(/ \(.*\)$/, '').toUpperCase();
    hdr.innerHTML = `
      <span class="market-panel-name">${shortName}</span>
      <span class="market-panel-count">${rows.length} pairs</span>
    `;
    panel.appendChild(hdr);

    for (const e of rows) {
      const key    = `${e.market}|${e.commodity}`;
      const arr    = pairMap.get(key) ?? [e];
      const { delta, prev } = pairDelta(arr);
      const range  = rangeMap.get(key) ?? { min: e.price, max: e.price };

      // Range bar fill %
      const fillPct = range.max === range.min ? 50
        : ((e.price - range.min) / (range.max - range.min)) * 100;

      // Delta chip
      let chipClass = 'flat', chipText = '—';
      if (delta > 0) { chipClass = 'up';   chipText = `▲ ${fmtPrice(delta)}`; }
      if (delta < 0) { chipClass = 'down'; chipText = `▼ ${fmtPrice(Math.abs(delta))}`; }

      const row = document.createElement('div');
      row.className = 'comm-row' + (activeQuery && e.commodity.toLowerCase().includes(activeQuery) ? ' row-hit' : '');
      row.dataset.commodity = e.commodity;
      row.tabIndex  = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `${e.commodity} history`);

      row.innerHTML = `
        <div class="comm-row-top">
          <span class="comm-name">${e.commodity}</span>
          <span class="comm-unit">${e.unit}</span>
        </div>
        <div class="range-bar-wrap">
          <span class="range-bar-min"><i class="rb-cap">Low</i>₦${fmtPrice(range.min)}</span>
          <div class="range-bar-track">
            <div class="range-bar-fill" style="width:${fillPct.toFixed(1)}%"></div>
          </div>
          <span class="range-bar-max"><i class="rb-cap">High</i>₦${fmtPrice(range.max)}</span>
        </div>
        <div class="comm-row-right">
          <span class="comm-price-cap">Latest</span><span class="comm-price">₦${fmtPrice(e.price)}</span>
          <span class="delta-chip ${chipClass}">${chipText}</span>
          <div class="comm-provenance">
            <span class="badge badge-${(e.via||'web').toLowerCase()}">${(e.via||'web').toUpperCase()}</span>
            <span class="comm-reporter">${e.by || ''}</span>
          </div>
        </div>
      `;

      row.addEventListener('click', () => openHistory(e.market, e.commodity));
      row.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openHistory(e.market, e.commodity); }
      });
      panel.appendChild(row);
    }

    grid.appendChild(panel);
  }

  renderFilterChips([...new Set(board.map(r => r.market))]);

  if (grid.parentElement) grid.parentElement.scrollTop = scrollTop;
}

// ── ⑤ WIRE FEED ───────────────────────────────────────────────────────────────
function renderFeed(allEntries) {
  const feed   = $('wireFeed');
  const latest = (allEntries || []).slice(0, 40);

  if (latest.length === 0) {
    feed.innerHTML = '<div class="wire-empty">Waiting for dispatches…</div>';
    lastFeed = [];
    return;
  }

  const newSeqs = new Set(latest.map(e => e.seq).filter(s => !seenSeqs.has(s)));
  for (const e of latest) seenSeqs.add(e.seq);

  feed.innerHTML = '';
  for (const e of latest) {
    const div = document.createElement('div');
    div.className = 'dispatch';

    div.innerHTML = `
      <div class="dispatch-time">${fmtTime(e.at)}</div>
      <div class="dispatch-body">
        <div class="dispatch-headline">${e.market} — ${e.commodity}</div>
        <div class="dispatch-detail">
          <span class="dispatch-price">₦${fmtPrice(e.price)} ${e.unit}</span>
          <span class="badge badge-${(e.via||'web').toLowerCase()}">${(e.via||'web').toUpperCase()}</span>
          <span>${e.by || 'anon'}</span>
        </div>
      </div>
    `;

    // Flash entries that arrived since the last render (not on first load)
    if (newSeqs.has(e.seq) && lastFeed.length > 0) {
      requestAnimationFrame(() => div.classList.add('flash'));
      div.addEventListener('animationend', () => div.classList.remove('flash'), { once: true });
    }

    feed.appendChild(div);
  }

  lastFeed = latest;
}

// ── HISTORY DRAWER ────────────────────────────────────────────────────────────
async function openHistory(market, commodity) {
  $('historyTitle').textContent = `${commodity} · ${market}`;
  $('historyBody').innerHTML = '<div class="history-empty">Loading…</div>';
  $('historyOverlay').hidden = false;
  $('historyClose').focus();

  try {
    const res = await apiFetch(
      `/api/history?market=${encodeURIComponent(market)}&commodity=${encodeURIComponent(commodity)}`
    );
    const { history: entries } = await res.json();

    if (!entries || entries.length === 0) {
      $('historyBody').innerHTML = '<div class="history-empty">No dispatches yet for this pair.</div>';
      return;
    }

    $('historyBody').innerHTML = '';
    for (const e of entries) {
      const row = document.createElement('div');
      row.className = 'history-row';
      row.innerHTML = `
        <span class="history-time">${fmtDateTime(e.at)}</span>
        <span>
          <span class="history-price">₦${fmtPrice(e.price)}</span>
          <span class="history-unit"> ${e.unit}</span>
          &nbsp;
          <span class="badge badge-${(e.via||'web').toLowerCase()}">${(e.via||'web').toUpperCase()}</span>
        </span>
        <span class="history-reporter">${e.by || 'anon'}</span>
      `;
      $('historyBody').appendChild(row);
    }
  } catch {
    $('historyBody').innerHTML = '<div class="history-empty">Failed to load history.</div>';
  }
}

$('historyClose').addEventListener('click', () => { $('historyOverlay').hidden = true; });
$('historyOverlay').addEventListener('click', e => {
  if (e.target === $('historyOverlay')) $('historyOverlay').hidden = true;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') $('historyOverlay').hidden = true;
});

// ── POST FORM ─────────────────────────────────────────────────────────────────
$('postForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('formRefusal').hidden = true;
  $('formSuccess').hidden = true;

  const data = {
    market:    $('fMarket').value,
    commodity: $('fCommodity').value,
    price:     Number($('fPrice').value),
    unit:      $('fUnit').value.trim(),
    by:        $('fBy').value.trim() || 'web-user',
  };

  try {
    const res  = await apiFetch('/api/prices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(data),
    });
    const body = await res.json();

    if (res.status === 422) {
      const el = $('formRefusal');
      el.textContent = body.refusal;
      el.hidden = false;
      return;
    }
    if (!res.ok) {
      const el = $('formRefusal');
      el.textContent = body.error ?? 'Server error';
      el.hidden = false;
      return;
    }

    const e2 = body.entry;
    const el = $('formSuccess');
    el.textContent = `✓ Dispatched — seq #${e2.seq}  ${e2.market} / ${e2.commodity}  ₦${fmtPrice(e2.price)} ${e2.unit}`;
    el.hidden = false;
    await poll();
  } catch {
    const el = $('formRefusal');
    el.textContent = 'Network error — is the server running?';
    el.hidden = false;
  }
});

// ── COPY BUTTONS ──────────────────────────────────────────────────────────────
document.querySelectorAll('.copy-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const id   = btn.dataset.copy;
    const text = btn.dataset.copyText ?? (id ? document.getElementById(id)?.textContent : '');
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch {
      if (id) {
        const el = document.getElementById(id);
        if (el) {
          const r = document.createRange();
          r.selectNode(el);
          window.getSelection().removeAllRanges();
          window.getSelection().addRange(r);
        }
      }
    }
    btn.textContent = 'COPIED';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = 'COPY'; btn.classList.remove('copied'); }, 1500);
  });
});

// ── MOBILE TAB BAR (app shell, ≤860px) ──────────────────────────────────────
// One view at a time; CSS shows/hides sections by body[data-tab]. Desktop is
// unaffected (the tab bar is display:none above 860px and no rules apply).
{
  document.body.dataset.tab = 'board';
  document.querySelectorAll('.tabbar-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.body.dataset.tab = btn.dataset.tab;
      document.querySelectorAll('.tabbar-btn').forEach(b =>
        b.classList.toggle('is-active', b === btn));
      window.scrollTo({ top: 0 });
    });
  });
}

// ── FX + FUEL SIGNALS ────────────────────────────────────────────────────────
async function fetchSignals() {
  try {
    const res  = await apiFetch('/api/signals');
    if (!res.ok) return;
    const data = await res.json();
    lastSignals = data;
    saveSnapshot();
    if (data.usd_ngn) usdNgn = data.usd_ngn;
    if (data.fuel)    renderFuelStrip(data.fuel);
    if (data.fuel?.pms) fuelPms = data.fuel.pms;
  } catch { /* non-critical */ }
}

function renderFuelStrip(fuel) {
  if (!fuel) return;

  function setCell(priceId, rangeId, value, range) {
    const pEl = $(priceId);
    const rEl = $(rangeId);
    if (!pEl) return;
    if (value) {
      pEl.textContent = `₦${fmtPrice(value)}`;
      pEl.className   = 'fuel-price';
    } else {
      pEl.textContent = '— AWAITING FEED';
      pEl.className   = 'fuel-price awaiting';
    }
    if (rEl) rEl.textContent = range ? `Range: ₦${range}` : '';
  }

  setCell('fuelPmsPrice', 'fuelPmsRange', fuel.pms, fuel.pms_range);
  setCell('fuelAgoPrice', 'fuelAgoRange', fuel.ago, null);
  setCell('fuelDpkPrice', 'fuelDpkRange', fuel.dpk, null);
  setCell('fuelLpgPrice', 'fuelLpgRange', fuel.lpg, null);
  if (fuel.lpg && fuel.lpg_note) $('fuelLpgRange').textContent = fuel.lpg_note + ' · per kg';

  const updEl = $('fuelUpdated');
  if (updEl && fuel.updated_at) {
    updEl.textContent = 'Updated ' + fmtTime(fuel.updated_at);
  }
}

// ── REAL-TIME STREAM ─────────────────────────────────────────────────────────
// Debounce: batch rapid pushes (e.g. telnet flood) into one board refresh.
let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => poll(), 300);
}

function openStream() {
  if (typeof EventSource === 'undefined') { usePolling = true; return; }

  const es = new EventSource(API_BASE + '/api/stream');

  es.addEventListener('ready', () => {
    // Stream is live; polling continues as backup but won't double-render
    // since renderFeed/renderBoard are idempotent on the same data.
  });

  es.addEventListener('entry', ev => {
    try {
      const entry = JSON.parse(ev.data);
      if (!cachedHistory.some(e => e.seq === entry.seq)) {
        cachedHistory = [entry, ...cachedHistory];
      }
      // Immediately prepend to feed with flash, then refresh board+hero
      prependDispatch(entry);
      scheduleRefresh();
    } catch { /* malformed — ignore */ }
  });

  es.onerror = () => {
    // On error, fall back to polling; EventSource will retry automatically
    // but we ensure the poll interval is active.
    usePolling = true;
    es.close();
    console.warn('[MarketWire] SSE stream error — falling back to polling');
  };
}

/** Prepend a single new dispatch to the wire feed with the flash animation. */
function prependDispatch(entry) {
  const feed = $('wireFeed');
  const empty = feed.querySelector('.wire-empty');
  if (empty) feed.innerHTML = '';

  if (seenSeqs.has(entry.seq)) return; // already shown
  seenSeqs.add(entry.seq);

  const div = document.createElement('div');
  div.className = 'dispatch';
  div.innerHTML = `
    <div class="dispatch-time">${fmtTime(entry.at)}</div>
    <div class="dispatch-body">
      <div class="dispatch-headline">${entry.market} — ${entry.commodity}</div>
      <div class="dispatch-detail">
        <span class="dispatch-price">₦${fmtPrice(entry.price)} ${entry.unit}</span>
        <span class="badge badge-${(entry.via||'web').toLowerCase()}">${(entry.via||'web').toUpperCase()}</span>
        <span>${entry.by || 'anon'}</span>
      </div>
    </div>
  `;

  // Flash this new entry
  requestAnimationFrame(() => div.classList.add('flash'));
  div.addEventListener('animationend', () => div.classList.remove('flash'), { once: true });

  feed.insertBefore(div, feed.firstChild);

  // Keep at most 40 dispatches in the DOM
  while (feed.children.length > 40) feed.removeChild(feed.lastChild);
}

// ── OFFLINE SNAPSHOT ─────────────────────────────────────────────────────────
// The last good board is kept in localStorage. If the network is down (or
// slow) at load, the app opens on those prices — clearly labelled with their
// age — instead of an empty shell, and live data replaces them the moment
// the connection returns.
let lastBoard = [];
let lastSignals = null;
const SNAPSHOT_KEY = 'marketwire-snapshot-v1';

function saveSnapshot() {
  if (!lastBoard.length) return;
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
      at: Date.now(),
      board: lastBoard,
      history: cachedHistory.slice(0, 300),
      signals: lastSignals,
    }));
  } catch { /* storage full/unavailable — non-critical */ }
}

function setSnapshotNote(text) {
  const note = $('snapshotNote');
  if (!note) return;
  note.hidden = !text;
  if (text) note.textContent = text;
}

function restoreSnapshot() {
  let snap = null;
  try { snap = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null'); } catch { /* ignore */ }
  if (!snap?.board?.length) return false;
  lastBoard = snap.board;
  cachedHistory = snap.history ?? [];
  renderBoard(snap.board, cachedHistory);
  renderTicker(snap.board, cachedHistory);
  renderHero(cachedHistory);
  renderFeed(cachedHistory);
  if (snap.signals) {
    lastSignals = snap.signals;
    if (snap.signals.usd_ngn) usdNgn = snap.signals.usd_ngn;
    if (snap.signals.fuel) renderFuelStrip(snap.signals.fuel);
    if (snap.signals.fuel?.pms) fuelPms = snap.signals.fuel.pms;
  }
  const when = new Date(snap.at).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
  setSnapshotNote(`Showing last known prices from ${when} — live data will replace them the moment your connection is back.`);
  return true;
}

addEventListener('online', () => { fetchSignals(); poll(); });
addEventListener('offline', () => {
  setSnapshotNote('You are offline — showing the last known prices. They will refresh the moment your connection returns.');
});

// ── BOOT ──────────────────────────────────────────────────────────────────────
(async () => {
  restoreSnapshot();
  try { await loadMeta(); } catch { /* offline — snapshot stays on screen */ }
  await fetchSignals();
  await poll();

  // Open SSE stream for real-time push
  openStream();

  // Polling runs regardless: as the primary if SSE fails, as a catch-all backup
  // that reconciles any entries the stream might have missed (reconnects, etc.)
  setInterval(async () => {
    await fetchSignals();
    await poll();
  }, 10_000);
})();

// ── BENCHO COMPOSITION BEHAVIOURS ───────────────────────────────────────────
{
  // Nav sides fade on scroll; the search pill stays floating.
  addEventListener('scroll', () => {
    document.body.classList.toggle('scrolled', scrollY > 260);
  }, { passive: true });

  // Search: ⌘K focuses; typing filters the market panels live.
  const input = $('searchInput');
  addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      input?.focus();
    }
  });
  // Suggestions while typing: markets + commodities, keyboard navigable.
  const suggestBox = $('searchSuggest');
  let suggestItems = [];
  // (activeQuery is declared with the poll state above)
  let suggestIdx = -1;
  const shortName = n => n.replace(/ \(.*\)$/, '');
  function suggestionPool() {
    return [
      ...markets.map(m => ({ label: shortName(m), type: 'Market', value: m, kind: 'market' })),
      ...commodities.map(c => {
        const name = typeof c === 'string' ? c : c.name;
        return { label: name, type: 'Commodity', value: name, kind: 'commodity' };
      }),
    ];
  }
  function closeSuggest() {
    if (suggestBox) { suggestBox.hidden = true; suggestBox.innerHTML = ''; }
    suggestItems = []; suggestIdx = -1;
  }
  function pickSuggestion(it) {
    if (!it) return;
    if (it.kind === 'market') {
      const chip = document.querySelector(`.chip[data-market="${CSS.escape(it.value)}"]`);
      closeSuggest();
      if (chip) chip.click();           // chip handler clears search + filters
      else window.__applyMarketFilter?.(it.value);
    } else {
      input.value = it.label;
      input.dispatchEvent(new Event('input'));
      closeSuggest();
      input.focus();
      setTimeout(() => {
        document.querySelector('.comm-row.row-hit')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    }
  }
  function renderSuggest(q) {
    if (!suggestBox || !q) { closeSuggest(); return; }
    const pool = suggestionPool();
    const hits = pool
      .filter(it => it.label.toLowerCase().includes(q))
      .sort((x, y) => x.label.toLowerCase().startsWith(q) - y.label.toLowerCase().startsWith(q))
      .slice(0, 7);
    if (!hits.length) { closeSuggest(); return; }
    suggestItems = hits; suggestIdx = -1;
    suggestBox.innerHTML = '';
    hits.forEach((it, i) => {
      const b = document.createElement('button');
      b.className = 'suggest-item';
      b.setAttribute('role', 'option');
      b.innerHTML = `<span></span><span class="suggest-type">${it.type}</span>`;
      b.querySelector('span').textContent = it.label;
      b.addEventListener('mousedown', e => { e.preventDefault(); pickSuggestion(it); });
      b.addEventListener('mousemove', () => {
        suggestIdx = i;
        suggestBox.querySelectorAll('.suggest-item').forEach((el, j) =>
          el.classList.toggle('is-active', j === suggestIdx));
      });
      suggestBox.appendChild(b);
    });
    suggestBox.hidden = false;
  }
  input?.addEventListener('keydown', e => {
    if (suggestBox?.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      suggestIdx = e.key === 'ArrowDown'
        ? Math.min(suggestIdx + 1, suggestItems.length - 1)
        : Math.max(suggestIdx - 1, 0);
      suggestBox.querySelectorAll('.suggest-item').forEach((el, j) =>
        el.classList.toggle('is-active', j === suggestIdx));
    } else if (e.key === 'Enter' && suggestIdx >= 0) {
      e.preventDefault();
      pickSuggestion(suggestItems[suggestIdx]);
    } else if (e.key === 'Escape') {
      closeSuggest();
    }
  });
  input?.addEventListener('blur', () => setTimeout(closeSuggest, 120));

  input?.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    activeQuery = q;
    renderSuggest(q);
    const nr = $('noResults');
    if (!q) {
      // Clearing search hands control back to the chips, reset to All.
      document.querySelectorAll('.comm-row').forEach(r => r.classList.remove('row-hit'));
      document.querySelectorAll('.chip').forEach(ch =>
        ch.classList.toggle('is-active', ch.dataset.market === 'all'));
      if (nr) nr.hidden = true;
      window.__applyMarketFilter?.('all');
      return;
    }
    // Typing supersedes the chip filter — clear its highlight so the two
    // never contradict each other.
    document.querySelectorAll('.chip').forEach(ch => ch.classList.remove('is-active'));
    document.querySelectorAll('.comm-row').forEach(r =>
      r.classList.toggle('row-hit', !!r.dataset.commodity && r.dataset.commodity.toLowerCase().includes(q)));
    let visible = 0;
    document.querySelectorAll('.market-panel').forEach(pn => {
      const hay = (pn.dataset.market + ' ' + pn.textContent).toLowerCase();
      const show = hay.includes(q);
      pn.style.display = show ? '' : 'none';
      if (show) visible++;
    });
    if (nr) {
      nr.hidden = visible !== 0;
      if (visible === 0) nr.textContent = `No markets or commodities match "${input.value.trim()}".`;
    }
  });

  // Sort: reorder market panels (Newest = board order, A–Z, Most active).
  $('sortSelect')?.addEventListener('change', e => {
    const grid = $('boardGrid');
    const panels = [...grid.querySelectorAll('.market-panel')];
    const by = {
      default: (a, b) => (+a.dataset.idx) - (+b.dataset.idx),
      az:      (a, b) => a.dataset.market.localeCompare(b.dataset.market),
      active:  (a, b) => b.querySelectorAll('.comm-row').length - a.querySelectorAll('.comm-row').length,
    }[e.target.value] ?? (() => 0);
    panels.sort(by).forEach(pn => grid.appendChild(pn));
  });

  // Hero badge: cross-fades between live facts every few seconds.
  const badge = $('heroBadge');
  if (badge) {
    const facts = () => [
      `${$('entryCount')?.textContent ?? '—'} dispatches filed`,
      usdNgn ? `USD/NGN ₦${fmtPrice(usdNgn)}` : null,
      fuelPms ? `Petrol signal ₦${fmtPrice(fuelPms)}/L` : null,
      'Three doors · one log',
    ].filter(f => f && !f.startsWith('—'));
    let i = 0;
    badge.textContent = facts()[0];
    setInterval(() => {
      const f = facts();
      i = (i + 1) % f.length;
      badge.classList.add('fade');
      setTimeout(() => { badge.textContent = f[i]; badge.classList.remove('fade'); }, 460);
    }, 4200);
  }

  // Fake multiplayer cursor: wanders near the headline, bubble types.
  const cursor = $('fakeCursor');
  const bubble = $('cursorBubble');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (cursor && bubble && !reduced && innerWidth > 860) {
    cursor.animate([
      { transform: 'translate(0, 0)' },
      { transform: 'translate(120px, 26px)' },
      { transform: 'translate(46px, 64px)' },
      { transform: 'translate(-30px, 20px)' },
      { transform: 'translate(0, 0)' },
    ], { duration: 14000, iterations: Infinity, easing: 'ease-in-out' });
    const msg = 'Prices land here first.';
    bubble.textContent = msg;
    (function pulseLoop() {
      bubble.style.opacity = '0';
      setTimeout(() => { bubble.textContent = msg; bubble.style.opacity = '1'; }, 600);
      setTimeout(pulseLoop, 5200);
    })();
  } else if (cursor) {
    cursor.style.display = 'none';
  }
}

// ── POST BUTTONS + CAROUSEL AUTO-PLAY ───────────────────────────────────────
{
  const reduced2 = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // On the mobile shell the Post section is hidden until its tab is active,
  // so plain #post anchors appear broken. Switch the tab instead.
  document.querySelectorAll('a[href="#post"]').forEach(a => {
    a.addEventListener('click', e => {
      if (innerWidth <= 860) {
        e.preventDefault();
        document.body.dataset.tab = 'post';
        document.querySelectorAll('.tabbar-btn').forEach(b =>
          b.classList.toggle('is-active', b.dataset.tab === 'post'));
        scrollTo({ top: 0 });
      }
    });
  });

  // Movers carousel: slow auto-play on mobile, pauses after a touch.
  const heroRow = document.querySelector('.hero-row');
  if (heroRow && !reduced2) {
    let holdUntil = 0;
    heroRow.addEventListener('pointerdown', () => { holdUntil = Date.now() + 15000; }, { passive: true });
    setInterval(() => {
      if (innerWidth > 860 || document.body.dataset.tab !== 'board' || document.hidden) return;
      if (Date.now() < holdUntil) return;
      const panel = heroRow.querySelector('.hero-panel');
      if (!panel) return;
      const step = panel.offsetWidth + 12;
      const max = heroRow.scrollWidth - heroRow.clientWidth - 4;
      heroRow.scrollTo({
        left: heroRow.scrollLeft >= max ? 0 : heroRow.scrollLeft + step,
        behavior: 'smooth',
      });
    }, 5200);
  }
}
