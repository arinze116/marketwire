/**
 * MarketWire — Telnet BBS adapter
 * Line-oriented, CRLF, netcat-compatible. No telnet negotiation.
 * State machine: MENU → (submenu) → MENU.
 * All validation goes through core.validate(); never re-implemented here.
 */

import { MARKETS, COMMODITY_NAMES, COMMODITIES, deriveBoard, history, validate } from './core.mjs';

const CRLF = '\r\n';

function line(s = '') { return s + CRLF; }

const BANNER = [
  '',
  '╔══════════════════════════════════════════════════════╗',
  '║  M A R K E T W I R E   //  Nigerian Price Board     ║',
  '║  One log. Three interfaces. Zero divergence.         ║',
  '╚══════════════════════════════════════════════════════╝',
  '',
].map(line).join('');

const MENU =
  line('  [B] Board      [M] Markets    [H] History') +
  line('  [P] Post price [Q] Quit') +
  line('');

function prompt(msg) { return msg; }  // just the string; we write it without CRLF so input lands on same line

/**
 * Format a board row.
 */
function fmtEntry(e) {
  return `${e.market.padEnd(28)} ${e.commodity.padEnd(14)} ${String(e.price).padStart(10)}  ${e.unit.padEnd(8)} [${e.via.toUpperCase()}] ${e.by}`;
}

/**
 * Handle one telnet session on a socket.
 * @param {import('node:net').Socket} socket
 * @param {object} logInstance  The live Log instance
 */
export function handleSession(socket, logInstance) {
  // Suppress telnet IAC negotiation bytes silently
  let buffer = '';
  let state = 'MENU'; // MENU | MARKET_SEL | COMMODITY_SEL | PRICE | UNIT | NAME | HISTORY_MARKET | HISTORY_COMMODITY
  let postData = {};

  function write(s) { socket.write(s); }
  function writeln(s = '') { socket.write(s + CRLF); }

  function showMenu() {
    state = 'MENU';
    write(CRLF + '────────────────────────────────────────────────────────' + CRLF);
    write(MENU);
    write(prompt('> '));
  }

  function showBoard() {
    const board = deriveBoard(logInstance.entries);
    writeln();
    writeln('  ── LIVE BOARD ─────────────────────────────────────────────────────────');
    writeln('  ' + 'MARKET'.padEnd(28) + ' ' + 'COMMODITY'.padEnd(14) + ' ' + 'PRICE (NGN)'.padStart(10) + '  ' + 'UNIT'.padEnd(8) + ' VIA   REPORTER');
    writeln('  ' + '─'.repeat(80));
    if (board.length === 0) {
      writeln('  (no entries yet)');
    } else {
      // Group by market
      for (const market of MARKETS) {
        const rows = board.filter(e => e.market === market);
        if (rows.length === 0) continue;
        writeln();
        writeln('  ▸ ' + market);
        for (const e of rows) {
          const ts = new Date(e.at).toISOString().slice(11, 16) + 'Z';
          writeln(`    ${e.commodity.padEnd(14)} ${String(e.price).padStart(12)} ${e.unit.padEnd(8)} [${e.via.toUpperCase().padEnd(6)}] ${e.by}  ${ts}`);
        }
      }
    }
    writeln();
  }

  function showMarkets() {
    writeln();
    writeln('  ── MARKETS ───────────────────────────────');
    MARKETS.forEach((m, i) => writeln(`  [${i + 1}] ${m}`));
    writeln();
  }

  function startPost() {
    postData = {};
    state = 'MARKET_SEL';
    writeln();
    writeln('  ── POST A PRICE ──────────────────────────');
    MARKETS.forEach((m, i) => writeln(`  [${i + 1}] ${m}`));
    writeln();
    write('  Market number: ');
  }

  function startHistory() {
    state = 'HISTORY_MARKET';
    writeln();
    writeln('  ── HISTORY — select market ───────────────');
    MARKETS.forEach((m, i) => writeln(`  [${i + 1}] ${m}`));
    writeln();
    write('  Market number: ');
  }

  // Send banner + menu on connect
  write(BANNER);
  write(MENU);
  write(prompt('> '));

  socket.on('data', (chunk) => {
    // Strip IAC sequences (0xFF prefix sequences)
    let raw = '';
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0xFF) { i += 2; continue; } // skip IAC + 2 bytes
      raw += String.fromCharCode(bytes[i]);
    }
    buffer += raw;

    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      const input = rawLine.replace(/\r/g, '').trim();
      handleInput(input);
    }
  });

  function handleInput(input) {
    switch (state) {

      case 'MENU': {
        const cmd = input.toUpperCase();
        if (cmd === 'B') { showBoard(); showMenu(); }
        else if (cmd === 'M') { showMarkets(); showMenu(); }
        else if (cmd === 'P') { startPost(); }
        else if (cmd === 'H') { startHistory(); }
        else if (cmd === 'Q') {
          writeln();
          writeln('  Goodbye. Prices stay on the wire.');
          writeln();
          socket.end();
        } else {
          writeln('  Unknown command. ' + Object.keys({ B:1,M:1,P:1,H:1,Q:1 }).join(' / '));
          write(prompt('> '));
        }
        break;
      }

      case 'MARKET_SEL': {
        const idx = parseInt(input, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= MARKETS.length) {
          writeln('  Invalid choice. Enter a number 1–' + MARKETS.length);
          write('  Market number: ');
          return;
        }
        postData.market = MARKETS[idx];
        state = 'COMMODITY_SEL';
        writeln();
        COMMODITIES.forEach((c, i) => writeln(`  [${i + 1}] ${c.name}  (default unit: ${c.unit})`));
        writeln();
        write('  Commodity number: ');
        break;
      }

      case 'COMMODITY_SEL': {
        const idx = parseInt(input, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= COMMODITIES.length) {
          writeln('  Invalid choice. Enter a number 1–' + COMMODITIES.length);
          write('  Commodity number: ');
          return;
        }
        postData.commodity = COMMODITIES[idx].name;
        postData.unit = COMMODITIES[idx].unit; // pre-fill default
        state = 'PRICE';
        write('  Price (NGN): ');
        break;
      }

      case 'PRICE': {
        // Use a placeholder non-empty unit so validate() isolates the price check.
        const v = validate({ market: postData.market, commodity: postData.commodity, price: input, unit: postData.unit });
        if (v.refusal) {
          writeln('  ' + v.refusal);
          write('  Price (NGN): ');
          return;
        }
        postData.price = Number(input);
        state = 'UNIT';
        write(`  Unit [${postData.unit}]: `);
        break;
      }

      case 'UNIT': {
        const unit = input.trim() || postData.unit; // accept default
        // Use the already-validated price so validate() isolates the unit check.
        const v = validate({ market: postData.market, commodity: postData.commodity, price: postData.price, unit });
        if (v.refusal) {
          writeln('  ' + v.refusal);
          write(`  Unit [${postData.unit}]: `);
          return;
        }
        postData.unit = unit;
        state = 'NAME';
        write('  Your name (reporter): ');
        break;
      }

      case 'NAME': {
        postData.by = input.trim() || 'anonymous';
        postData.via = 'telnet';

        const result = logInstance.append(postData);
        writeln();
        if (result.refusal) {
          writeln('  ' + result.refusal);
        } else {
          const e = result.entry;
          writeln(`  ✓ Posted — seq #${e.seq}  ${e.market} / ${e.commodity}  ${e.price} ${e.unit}`);
        }
        showMenu();
        break;
      }

      case 'HISTORY_MARKET': {
        const idx = parseInt(input, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= MARKETS.length) {
          writeln('  Invalid choice. Enter a number 1–' + MARKETS.length);
          write('  Market number: ');
          return;
        }
        postData.histMarket = MARKETS[idx];
        state = 'HISTORY_COMMODITY';
        writeln();
        COMMODITIES.forEach((c, i) => writeln(`  [${i + 1}] ${c.name}`));
        writeln();
        write('  Commodity number: ');
        break;
      }

      case 'HISTORY_COMMODITY': {
        const idx = parseInt(input, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= COMMODITIES.length) {
          writeln('  Invalid choice. Enter a number 1–' + COMMODITIES.length);
          write('  Commodity number: ');
          return;
        }
        const commodity = COMMODITIES[idx].name;
        const entries = history(logInstance.entries, postData.histMarket, commodity);
        writeln();
        writeln(`  ── HISTORY: ${postData.histMarket} / ${commodity} ───────`);
        if (entries.length === 0) {
          writeln('  No dispatches yet for this pair.');
        } else {
          for (const e of entries) {
            const ts = new Date(e.at).toISOString().slice(0, 19).replace('T', ' ') + 'Z';
            writeln(`  ${ts}  ${String(e.price).padStart(10)} ${e.unit.padEnd(8)} [${e.via.toUpperCase()}] ${e.by}`);
          }
        }
        writeln();
        showMenu();
        break;
      }
    }
  }

  socket.on('error', () => socket.destroy());
}
