import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const repoRoot = path.resolve(import.meta.dir, '..');
const activeClients = new Set<Client>();
let api: ReturnType<typeof Bun.serve>;

function entryCommand(entry: string): { command: string; args: string[] } {
  return entry.endsWith('.js')
    ? { command: 'node', args: [entry] }
    : { command: 'bun', args: ['run', entry] };
}

function createTransport(
  env: Record<string, string>,
  entry = process.env['MCP_TEST_ENTRY'] ?? 'src/index.ts',
): StdioClientTransport {
  const command = entryCommand(entry);
  return new StdioClientTransport({
    ...command,
    cwd: repoRoot,
    env,
    stderr: 'pipe',
  });
}

async function connect(
  mode: 'modern' | 'legacy',
  entry?: string,
): Promise<{ client: Client; transport: StdioClientTransport; stderr: string[] }> {
  const stderr: string[] = [];
  const transport = createTransport(
    {
      FIRECRAWL_API_KEY: 'test-key',
      FIRECRAWL_API_URL: `http://127.0.0.1:${api.port}`,
      LOG_LEVEL: 'info',
    },
    entry,
  );
  transport.stderr?.on('data', (chunk) => stderr.push(String(chunk)));

  const client = new Client(
    { name: `firecrawl-test-${mode}`, version: '1.0.0' },
    mode === 'modern' ? { versionNegotiation: { mode: { pin: '2026-07-28' } } } : undefined,
  );
  await client.connect(transport);
  activeClients.add(client);
  return { client, transport, stderr };
}

beforeEach(() => {
  api = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === '/search') {
        return Response.json({
          success: true,
          data: {
            web: [
              {
                url: 'https://example.com/result',
                title: 'Mock result',
                description: 'Mocked Firecrawl response',
                position: 1,
              },
            ],
          },
        });
      }
      return Response.json({ success: false, error: 'Not found' }, { status: 404 });
    },
  });
});

afterEach(async () => {
  await Promise.all([...activeClients].map((client) => client.close()));
  activeClients.clear();
  await api.stop(true);
});

describe('MCP 2026-07-28 over stdio', () => {
  test('discovers, lists, and calls through the official modern client', async () => {
    const { client, stderr } = await connect('modern');

    expect(client.getProtocolEra()).toBe('modern');
    expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
    expect(client.getServerCapabilities()?.tools?.listChanged).toBe(true);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(['scrape', 'search']);

    const result = await client.callTool({
      name: 'search',
      arguments: { queries: 'mcp v2', limit: 1 },
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      success: true,
      totalQueries: 1,
      successCount: 1,
    });
    expect(stderr.join('')).toContain('MCP stdio server started');
  });

  test('serves a legacy initialize/list/call flow on one pinned instance', async () => {
    const { client } = await connect('legacy');

    expect(client.getProtocolEra()).toBe('legacy');
    expect(client.getNegotiatedProtocolVersion()).toBe('2025-11-25');
    expect(client.getServerCapabilities()?.tools?.listChanged).toBe(false);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['scrape', 'search']);
    const result = await client.callTool({
      name: 'search',
      arguments: { queries: 'legacy', limit: 1 },
    });
    expect(result.structuredContent).toMatchObject({ success: true, totalQueries: 1 });
  });

  test('closes the spawned stdio process cleanly', async () => {
    const { client, transport } = await connect('modern');
    expect(transport.pid).not.toBeNull();
    activeClients.delete(client);
    await client.close();
    expect(transport.pid).toBeNull();
  });

  test('reject mode refuses legacy while still accepting a modern opening', async () => {
    const rejectEntry = 'tests/fixtures/reject-server.ts';
    const legacyTransport = createTransport(
      { FIRECRAWL_API_KEY: 'test-key', LOG_LEVEL: 'error' },
      rejectEntry,
    );
    const legacyClient = new Client({ name: 'reject-legacy', version: '1.0.0' });
    await expect(legacyClient.connect(legacyTransport)).rejects.toThrow(/protocol version/i);
    await legacyTransport.close();

    const modern = await connect('modern', rejectEntry);
    expect(modern.client.getProtocolEra()).toBe('modern');
    expect((await modern.client.listTools()).tools).toHaveLength(2);
  });
});
