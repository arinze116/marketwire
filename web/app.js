/**
 * MarketWire — Web app
 * Wire Room design. Polls every 10s. All server calls go through API_BASE.
 */

// ── API base — single constant to change for deployment ──────────────────────
const API_BASE = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ? `${window.location.protocol}//${window.location.hostname}:8787`
  : 'https://marketwire.145-241-165-116.sslip.io';

// ── State ─────────────────────────────────────────────────────────────────────
let markets    = [];
let commodities = [];
let lastBoard  = [];
let lastFeed   = [];   // last 30 entries for the wire feed
let isWireDown = false;
let seenSeqs   = new Set(); // tracks dispatch seqs for flash animation

// ── Helpers ───────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

function fmtPrice(n) {
  return Number(n).toLocaleString('en-NG', { maximumFractionDigits: 0 });
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('en-NG', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function fmtDateTime(ts) {
  return new Date(ts).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
}

function badgeEl(via) {
  const span = document.createElement('span');
  span.className = `badge badge-${via.toLowerCase()}`;
  span.textContent = via.toUpperCase();
  return span;
}

// ── Clock ─────────────────────────────────────────────────────────────────────
function tickClock() {
  const now = new Date().toLocaleTimeString('en-NG', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  $('clock').textContent = now + ' WAT';
}
setInterval(tickClock, 1000);
tickClock();

// ── Wire status ───────────────────────────────────────────────────────────────
function setWireStatus(down) {
  isWireDown = down;
  const el = $('wireStatus');
  el.textContent = down ? 'WIRE DOWN' : '';
}

// ── API calls ─────────────────────────────────────────────────────────────────
async function apiFetch(path, opts) {
  const res = await fetch(API_BASE + path, opts);
  return res;
}

// ── Load markets + commodities once ──────────────────────────────────────────
async function loadMeta() {
  const [mRes, cRes] = await Promise.all([
    apiFetch('/api/markets'),
    apiFetch('/api/commodities'),
  ]);
  const mData = await mRes.json();
  const cData = await cRes.json();
  markets     = mData.markets    ?? [];
  commodities = cData.commodities ?? [];

  // Populate selects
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

  // Auto-fill unit when commodity selected
  cSel.addEventListener('change', () => {
    const selected = cSel.selectedOptions[0];
    if (selected?.dataset.unit) {
      $('fUnit').value = selected.dataset.unit;
    }
  });

  // Set MCP URL
  $('mcpUrl').textContent = `${API_BASE || window.location.origin}/mcp`;
  $('webUrl').textContent = window.location.href;
}

// ── Poll board ────────────────────────────────────────────────────────────────
async function pollBoard() {
  try {
    const [bRes, hRes] = await Promise.all([
      apiFetch('/api/board'),
      apiFetch('/health'),
    ]);
    if (!bRes.ok) throw new Error('board fetch failed');
    const { board } = await bRes.json();
    const { entries: count } = await hRes.json();

    setWireStatus(false);
    $('entryCount').textContent = `${count} entr${count === 1 ? 'y' : 'ies'}`;
    renderBoard(board);

    // Wire feed: use the latest 30 entries from the whole log
    const fRes = await apiFetch('/api/history?market=&commodity=');
    if (fRes.ok) {
      const { history } = await fRes.json();
      renderFeed(history);
    }
  } catch (e) {
    setWireStatus(true);
  }
}

// ── Render board ──────────────────────────────────────────────────────────────
function renderBoard(board) {
  const container = $('boardContainer');
  if (!board || board.length === 0) {
    container.innerHTML = '<div class="board-empty">No prices yet.</div>';
    lastBoard = [];
    return;
  }

  // Build a map of previous prices for change arrows
  const prevPrices = {};
  for (const e of lastBoard) {
    prevPrices[`${e.market}|${e.commodity}`] = e.price;
  }

  // Group by market, preserving market order
  const grouped = {};
  for (const e of board) {
    if (!grouped[e.market]) grouped[e.market] = [];
    grouped[e.market].push(e);
  }

  // Preserve scroll position
  const scrollTop = container.scrollTop;
  container.innerHTML = '';

  for (const market of markets) {
    const rows = grouped[market];
    if (!rows || rows.length === 0) continue;

    const group = document.createElement('div');
    group.className = 'market-group';

    const heading = document.createElement('div');
    heading.className = 'market-name';
    heading.textContent = market;
    group.appendChild(heading);

    // Sort by commodity order
    const commOrder = commodities.map(c => typeof c === 'string' ? c : c.name);
    rows.sort((a, b) => commOrder.indexOf(a.commodity) - commOrder.indexOf(b.commodity));

    for (const e of rows) {
      const key = `${e.market}|${e.commodity}`;
      const prev = prevPrices[key];
      let arrow = '·', arrowClass = 'flat';
      if (prev !== undefined) {
        if (e.price > prev) { arrow = '▲'; arrowClass = 'up'; }
        else if (e.price < prev) { arrow = '▼'; arrowClass = 'down'; }
      }

      const row = document.createElement('div');
      row.className = 'commodity-row';
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `${e.commodity} history`);

      row.innerHTML = `
        <span class="comm-name">${e.commodity}</span>
        <span class="comm-unit">${e.unit}</span>
        <span class="comm-price">₦${fmtPrice(e.price)}</span>
        <span class="comm-change ${arrowClass}">${arrow}</span>
        <span class="comm-meta">
          <span class="badge badge-${(e.via || 'web').toLowerCase()}">${(e.via || 'web').toUpperCase()}</span>
          <span class="comm-reporter">${e.by || ''}</span>
        </span>
      `;

      row.addEventListener('click', () => openHistory(e.market, e.commodity));
      row.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openHistory(e.market, e.commodity); } });
      group.appendChild(row);
    }

    container.appendChild(group);
  }

  container.scrollTop = scrollTop;
  lastBoard = board;
}

// ── Render wire feed ──────────────────────────────────────────────────────────
function renderFeed(entries) {
  const list = $('feedList');
  const latest = entries.slice(0, 30);

  if (latest.length === 0) {
    list.innerHTML = '<div class="feed-empty">Waiting for dispatches…</div>';
    lastFeed = [];
    return;
  }

  // Find new seqs
  const newSeqs = new Set(latest.map(e => e.seq).filter(s => !seenSeqs.has(s)));
  for (const s of newSeqs) seenSeqs.add(s);

  list.innerHTML = '';
  for (const e of latest) {
    const div = document.createElement('div');
    div.className = 'dispatch' + (newSeqs.has(e.seq) && seenSeqs.size > latest.length ? ' flash' : '');

    div.innerHTML = `
      <div class="dispatch-line">
        <span class="dispatch-time">${fmtTime(e.at)}</span>
        <span class="badge badge-${(e.via || 'web').toLowerCase()}">${(e.via || 'web').toUpperCase()}</span>
        <span class="dispatch-main">${e.market}</span>
      </div>
      <div class="dispatch-sub">
        <span class="dispatch-commodity">${e.commodity}</span>
        &mdash;
        <span class="dispatch-price">₦${fmtPrice(e.price)}</span>
        <span class="dispatch-unit">${e.unit}</span>
        &mdash;
        <span class="dispatch-reporter">${e.by || 'anon'}</span>
      </div>
    `;

    // Trigger flash on new dispatches
    if (newSeqs.has(e.seq)) {
      requestAnimationFrame(() => div.classList.add('flash'));
      div.addEventListener('animationend', () => div.classList.remove('flash'), { once: true });
    }

    list.appendChild(div);
  }

  lastFeed = latest;
}

// ── History drawer ────────────────────────────────────────────────────────────
async function openHistory(market, commodity) {
  $('historyTitle').textContent = `${commodity} · ${market}`;
  $('historyBody').innerHTML = '<div class="history-empty">Loading…</div>';
  $('historyOverlay').hidden = false;
  $('historyClose').focus();

  try {
    const res = await apiFetch(`/api/history?market=${encodeURIComponent(market)}&commodity=${encodeURIComponent(commodity)}`);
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
          <span class="badge badge-${(e.via || 'web').toLowerCase()}">${(e.via || 'web').toUpperCase()}</span>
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

// ── Post form ─────────────────────────────────────────────────────────────────
$('postForm').addEventListener('submit', async e => {
  e.preventDefault();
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
    const res = await apiFetch('/api/prices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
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

    // Refresh immediately
    await pollBoard();
  } catch {
    const el = $('formRefusal');
    el.textContent = 'Network error — is the server running?';
    el.hidden = false;
  }
});

// ── Copy buttons ──────────────────────────────────────────────────────────────
document.querySelectorAll('.copy-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const targetId = btn.dataset.copy;
    const directText = btn.dataset.copyText;
    const text = directText ?? (targetId ? document.getElementById(targetId)?.textContent : '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback: select the element
      const el = targetId ? document.getElementById(targetId) : null;
      if (el) {
        const range = document.createRange();
        range.selectNode(el);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      }
    }
    btn.textContent = 'COPIED';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = 'COPY'; btn.classList.remove('copied'); }, 1500);
  });
});

// ── Boot ──────────────────────────────────────────────────────────────────────
(async () => {
  await loadMeta();
  await pollBoard();
  setInterval(pollBoard, 10_000);
})();
