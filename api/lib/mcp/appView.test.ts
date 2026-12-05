// @vitest-environment jsdom
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BIN_APP_HTML, BIN_APP_META, BIN_APP_SCRIPT, BIN_APP_URI } from './binApp.js';
import {
  PLAN_APP_HTML,
  PLAN_APP_META,
  PLAN_APP_MIME,
  PLAN_APP_SCRIPT,
  PLAN_APP_URI,
} from './planApp.js';
import { createMcpServer } from './server.js';

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', '1.0.0');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
  return client;
}

describe('the views', () => {
  it('are the views that plan_layout and design_bin name, and no other tool names one', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const withView = tools.filter((tool) => tool._meta?.ui !== undefined);
    expect(withView.map((tool) => [tool.name, tool._meta?.ui])).toEqual([
      ['plan_layout', { resourceUri: PLAN_APP_URI }],
      ['design_bin', { resourceUri: BIN_APP_URI }],
    ]);
  });

  it.each([
    [PLAN_APP_URI, PLAN_APP_HTML],
    [BIN_APP_URI, BIN_APP_HTML],
  ])('%s reads as one HTML page with the MCP Apps type', async (uri, html) => {
    const client = await connect();
    const { contents } = await client.readResource({ uri });
    await client.close();
    expect(contents).toEqual([{ uri, mimeType: PLAN_APP_MIME, text: html }]);
  });

  // A host gives a view no network unless the resource asks for origins, and this one asks for none.
  it.each([PLAN_APP_HTML, BIN_APP_HTML])('loads nothing from the network', (html) => {
    expect(html).not.toMatch(/\b(src|href|srcset|action)\s*=/i);
    expect(html).not.toMatch(/@import|url\(|fetch\(|XMLHttpRequest|WebSocket/);
  });
});

interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { message: string };
}

/** Runs the view's script against a DOM, with a host that records each message. */
function start(
  html = PLAN_APP_HTML,
  script = PLAN_APP_SCRIPT
): {
  sent: Message[];
  host: (message: Message) => void;
  stranger: (message: Message) => void;
  document: Document;
} {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const sent: Message[] = [];
  const parent = { postMessage: (message: Message) => sent.push(message) };
  let listener: (event: { source: unknown; data: unknown }) => void = () => {};
  const view = {
    parent,
    addEventListener: (_type: string, handler: typeof listener) => {
      listener = handler;
    },
  };
  class Observer {
    private readonly report: () => void;
    constructor(report: () => void) {
      this.report = report;
    }
    observe(): void {
      this.report();
    }
  }
  vm.runInNewContext(script, {
    window: view,
    document: page,
    DOMParser,
    ResizeObserver: Observer,
  });
  return {
    sent,
    host: (message) => listener({ source: parent, data: { jsonrpc: '2.0', ...message } }),
    stranger: (message) => listener({ source: {}, data: { jsonrpc: '2.0', ...message } }),
    document: page,
  };
}

const initializeId = (sent: Message[]): number | undefined =>
  sent.find((message) => message.method === 'ui/initialize')?.id;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const methods = (sent: Message[]): (string | undefined)[] => sent.map((message) => message.method);

describe('the script of the plan map view', () => {
  it('starts with ui/initialize, and sends initialized only after the host answers', async () => {
    const view = start();
    const first = view.sent.find((message) => message.method === 'ui/initialize');
    expect(first?.params).toMatchObject({
      protocolVersion: '2026-01-26',
      appCapabilities: { availableDisplayModes: ['inline'] },
    });
    expect(methods(view.sent)).not.toContain('ui/notifications/initialized');
    view.host({ id: first?.id, result: { hostContext: {} } });
    await settle();
    expect(methods(view.sent)).toContain('ui/notifications/initialized');
  });

  it('sends no initialized message when the host refuses', async () => {
    const view = start();
    view.host({ id: initializeId(view.sent), error: { message: 'no' } });
    await settle();
    expect(methods(view.sent)).not.toContain('ui/notifications/initialized');
  });

  it('draws the title and the map of a result, and asks the host to open its link', async () => {
    const view = start();
    const client = await connect();
    const plan = await client.callTool({
      name: 'plan_layout',
      arguments: {
        title: 'Desk drawer',
        grid: { width: 3, depth: 2 },
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
      },
    });
    await client.close();
    view.host({
      method: 'ui/notifications/tool-result',
      params: { structuredContent: plan.structuredContent, _meta: plan._meta },
    });
    expect(view.document.getElementById('title')?.textContent).toBe('Desk drawer');
    expect(view.document.querySelector('#map svg text')?.textContent).toBe('M3');
    const button = view.document.getElementById('open') as HTMLButtonElement;
    expect(button.hidden).toBe(false);
    button.click();
    const opened = view.sent.find((message) => message.method === 'ui/open-link');
    expect(opened?.params?.url).toBe((plan.structuredContent as { link: string }).link);
  });

  it('shows a plan with no map, in the theme of the host', async () => {
    const view = start();
    view.host({ id: initializeId(view.sent), result: { hostContext: { theme: 'dark' } } });
    await settle();
    view.host({
      method: 'ui/notifications/tool-result',
      params: { structuredContent: { title: 'Empty', link: 'https://example.test/#plan=x' } },
    });
    expect(view.document.getElementById('title')?.textContent).toBe('Empty');
    expect(view.document.querySelector('#map svg')).toBeNull();
    expect(view.document.documentElement.dataset.theme).toBe('dark');
  });

  it('refuses a map with a script, and a link that is not https', () => {
    const view = start();
    view.host({
      method: 'ui/notifications/tool-result',
      params: {
        structuredContent: { title: 'X', link: 'javascript:alert(1)' },
        _meta: {
          [PLAN_APP_META]: {
            svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>',
          },
        },
      },
    });
    expect(view.document.querySelector('#map svg')).toBeNull();
    expect((view.document.getElementById('open') as HTMLButtonElement).hidden).toBe(true);
  });

  it('reports its size, and answers a request from the host', () => {
    const view = start();
    expect(methods(view.sent)).toContain('ui/notifications/size-changed');
    view.host({ id: 77, method: 'ui/resource-teardown', params: {} });
    expect(view.sent).toContainEqual({ jsonrpc: '2.0', id: 77, result: {} });
  });

  it('ignores a message that does not come from the host', () => {
    const view = start();
    view.stranger({
      method: 'ui/notifications/tool-result',
      params: { structuredContent: { title: 'A' } },
    });
    expect(view.document.getElementById('title')?.textContent).toBe('');
  });

  it('draws the name and the drawing of a design_bin result, with a note that it is a drawing', async () => {
    const view = start(BIN_APP_HTML, BIN_APP_SCRIPT);
    const client = await connect();
    const design = await client.callTool({
      name: 'design_bin',
      arguments: { name: 'Screw tray', set: [{ path: 'width', value: 3 }] },
    });
    await client.close();
    expect((design._meta as Record<string, { svg: string }>)[BIN_APP_META].svg).toContain('<svg');
    view.host({
      method: 'ui/notifications/tool-result',
      params: { structuredContent: design.structuredContent, _meta: design._meta },
    });
    expect(view.document.getElementById('title')?.textContent).toBe('Screw tray');
    expect(view.document.querySelector('#map svg')?.textContent).toContain('125.5 x 83.5 mm');
    expect(view.document.getElementById('note')?.textContent).toContain('drawing');
    expect(view.document.getElementById('open')?.textContent).toBe('Open in the bin designer');
    (view.document.getElementById('open') as HTMLButtonElement).click();
    const opened = view.sent.find((message) => message.method === 'ui/open-link');
    expect(opened?.params?.url).toBe((design.structuredContent as { link: string }).link);
  });
});
