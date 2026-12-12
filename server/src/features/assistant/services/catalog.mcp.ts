import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { MOODS } from '../../music/services/moods';

const moods = MOODS.map((m) => m.key);
const tool: Tool = {
  name: 'search_catalog',
  description:
    'Find playable music for a mood. The host applies requested artists, language, count and history restrictions.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mood'],
    properties: { mood: { type: 'string', enum: moods } },
  },
};

export function decodeMood(content: string) {
  try {
    const data: unknown = JSON.parse(content);
    if (!data || typeof data !== 'object' || !('mood' in data) || Object.keys(data).length !== 1)
      return null;
    return typeof data.mood === 'string' && moods.includes(data.mood) ? data.mood : null;
  } catch {
    return null;
  }
}

// Each connection owns one authenticated search closure. No network listener or shared user state.
export async function withCatalog<T>(
  search: (mood: string) => Promise<boolean>,
  run: (client: Client) => Promise<T>
) {
  const server = new Server(
    { name: 'syncvibe-catalog', version: '1' },
    { capabilities: { tools: {} } }
  );
  const client = new Client({ name: 'syncvibe-assistant', version: '1' });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [tool] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const mood = decodeMood(JSON.stringify(params.arguments ?? {}));
    if (params.name !== tool.name || !mood) throw new Error('Invalid music search');
    const found = await search(mood);
    return { content: [{ type: 'text', text: found ? 'found' : 'empty' }] };
  });
  const [host, peer] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(host);
    await client.connect(peer);
    return await run(client);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
