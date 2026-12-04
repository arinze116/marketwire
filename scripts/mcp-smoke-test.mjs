// A real MCP client session against the live MarketWire server —
// the same handshake any MCP host (Claude, Cursor, …) performs.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.env.MCP_URL || 'https://node1.taild90918.ts.net/mcp');
const client = new Client({ name: 'marketwire-install-test', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(url));
console.log('CONNECTED ✓  server:', JSON.stringify(client.getServerVersion()));

const { tools } = await client.listTools();
console.log('\nTOOLS INSTALLED (' + tools.length + '):');
for (const t of tools) console.log(' -', t.name, '—', (t.description || '').slice(0, 70));

const markets = await client.callTool({ name: 'marketwire_markets', arguments: {} });
console.log('\nmarketwire_markets →', markets.content[0].text.slice(0, 220));

const board = await client.callTool({ name: 'marketwire_board', arguments: {} });
const boardText = board.content[0].text;
console.log('\nmarketwire_board →', boardText.slice(0, 300));
console.log('   …board payload chars:', boardText.length);
await client.close();
console.log('\nMCP SESSION CLEAN ✓');
