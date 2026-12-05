import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { PLAN_APP_HTML, PLAN_APP_MIME, PLAN_APP_URI } from './planApp.js';
import { createMcpServer } from './server.js';

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', '1.0.0');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
  return client;
}

describe('the plan map view', () => {
  it('is the view that plan_layout names, and no other tool names one', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const withView = tools.filter((tool) => tool._meta?.ui !== undefined);
    expect(withView.map((tool) => tool.name)).toEqual(['plan_layout']);
    expect(withView[0]._meta?.ui).toEqual({ resourceUri: PLAN_APP_URI });
  });

  it('reads as one HTML page with the MCP Apps type', async () => {
    const client = await connect();
    const { contents } = await client.readResource({ uri: PLAN_APP_URI });
    await client.close();
    expect(contents).toEqual([{ uri: PLAN_APP_URI, mimeType: PLAN_APP_MIME, text: PLAN_APP_HTML }]);
  });

  // A host gives a view no network unless the resource asks for origins, and this one asks for none.
  it('loads nothing from the network', () => {
    expect(PLAN_APP_HTML).not.toMatch(/\s(src|href)=/);
    expect(PLAN_APP_HTML).not.toMatch(/@import|url\(|fetch\(|XMLHttpRequest|WebSocket/);
  });

  it('follows the handshake of the specification', () => {
    for (const method of [
      'ui/initialize',
      'ui/notifications/initialized',
      'ui/notifications/tool-result',
      'ui/notifications/size-changed',
      'ui/open-link',
    ]) {
      expect(PLAN_APP_HTML, method).toContain(`'${method}'`);
    }
  });
});
