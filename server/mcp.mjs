/**
 * MarketWire — MCP adapter
 * Mounts McpServer on Streamable HTTP at /mcp.
 * Four tools: marketwire_board, marketwire_post_price,
 *             marketwire_history, marketwire_markets.
 * All reads/writes go through core functions; no logic duplicated here.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  MARKETS,
  COMMODITY_NAMES,
  COMMODITIES,
  deriveBoard,
  history,
} from './core.mjs';

/**
 * @param {object} logInstance  The live Log
 * @returns {{ handleRequest(req, res): Promise<void> }}
 */
export function createMcpHandler(logInstance) {
  // A fresh McpServer per request: an McpServer can connect to exactly one
  // transport in its lifetime, so sharing one across requests throws
  // "Already connected to a transport" on the second request of any session.
  function buildServer() {
  const server = new McpServer({
    name:    'marketwire',
    version: '1.0.0',
  });

  // ── marketwire_board ───────────────────────────────────────────────────────
  server.tool(
    'marketwire_board',
    'Get the current commodity price board (latest price per market/commodity).',
    {},
    async () => {
      const board = deriveBoard(logInstance.entries);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(board, null, 2),
        }],
      };
    },
  );

  // ── marketwire_markets ─────────────────────────────────────────────────────
  server.tool(
    'marketwire_markets',
    'List all supported markets and commodities.',
    {},
    async () => {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ markets: MARKETS, commodities: COMMODITIES }, null, 2),
        }],
      };
    },
  );

  // ── marketwire_history ─────────────────────────────────────────────────────
  server.tool(
    'marketwire_history',
    'Get price history for a specific market/commodity pair, newest first.',
    {
      market:    z.string().describe('Market name (from marketwire_markets)'),
      commodity: z.string().describe('Commodity name (from marketwire_markets)'),
    },
    async ({ market, commodity }) => {
      const entries = history(logInstance.entries, market, commodity);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(entries, null, 2),
        }],
      };
    },
  );

  // ── marketwire_post_price ──────────────────────────────────────────────────
  server.tool(
    'marketwire_post_price',
    'Post a new commodity price observation to the wire.',
    {
      market:    z.string().describe('Market name'),
      commodity: z.string().describe('Commodity name'),
      price:     z.number().describe('Price in NGN'),
      unit:      z.string().describe('Unit of measure'),
      by:        z.string().optional().describe('Reporter name'),
    },
    async ({ market, commodity, price, unit, by }) => {
      const result = logInstance.append({ market, commodity, price, unit, by, via: 'mcp' });
      if (result.refusal) {
        return {
          content: [{
            type: 'text',
            text: result.refusal,
          }],
        };
      }
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result.entry, null, 2),
        }],
      };
    },
  );

  return server;
  }

  /**
   * Handle one HTTP request for the /mcp endpoint.
   * Uses stateless mode (new server + transport per request).
   */
  async function handleRequest(req, res) {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless
    });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  return { handleRequest };
}
