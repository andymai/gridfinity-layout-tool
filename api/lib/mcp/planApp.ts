import type { McpServer } from '@modelcontextprotocol/server';

export const PLAN_APP_URI = 'ui://gridfinity-layout-tool/plan-map';
export const PLAN_APP_MIME = 'text/html;profile=mcp-app';
/** The key of the map in the `_meta` of a `plan_layout` result. */
export const PLAN_APP_META = 'gridfinitylayouttool.com/planMap';

// A host gives a view no network by default, so the page holds its style and its script.
// The host is the only party that the view talks to, and the browser sandbox holds the view,
// so the target origin of each message is open, as the MCP Apps specification shows.
export const PLAN_APP_SCRIPT = `
(() => {
  const KEY = ${JSON.stringify(PLAN_APP_META)};
  const map = document.getElementById('map');
  const title = document.getElementById('title');
  const open = document.getElementById('open');
  const pending = new Map();
  let nextId = 1;
  let link = null;
  const post = (message) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      post({ id, method, params });
    });
  const theme = (context) => {
    if (!context) return;
    if (context.theme) document.documentElement.dataset.theme = context.theme;
    const variables = context.styles && context.styles.variables;
    for (const [name, value] of Object.entries(variables || {})) {
      if (name.startsWith('--') && typeof value === 'string') {
        document.documentElement.style.setProperty(name, value);
      }
    }
  };
  const show = (result) => {
    const data = (result && result.structuredContent) || {};
    const picture = result && result._meta && result._meta[KEY];
    title.textContent = typeof data.title === 'string' ? data.title : '';
    map.replaceChildren();
    if (picture && typeof picture.svg === 'string') {
      const parsed = new DOMParser().parseFromString(picture.svg, 'image/svg+xml');
      const root = parsed.documentElement;
      if (root.nodeName === 'svg' && !parsed.querySelector('script, foreignObject')) {
        root.setAttribute('role', 'img');
        root.setAttribute('aria-label', 'The drawer from above, with its front at the bottom');
        map.append(document.importNode(root, true));
      }
    }
    link = typeof data.link === 'string' && data.link.startsWith('https://') ? data.link : null;
    open.hidden = link === null;
  };
  open.addEventListener('click', () => {
    if (link !== null) request('ui/open-link', { url: link }).catch(() => {});
  });
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.jsonrpc !== '2.0') return;
    if (message.method === undefined) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(String(message.error.message)));
      else waiter.resolve(message.result);
    } else if (message.method === 'ui/notifications/tool-result') {
      show(message.params);
    } else if (message.method === 'ui/notifications/host-context-changed') {
      theme(message.params);
    } else if (message.id !== undefined) {
      // The host waits for an answer to each request, the teardown request included.
      post({ id: message.id, result: {} });
    }
  });
  new ResizeObserver(() => {
    const box = document.documentElement.getBoundingClientRect();
    post({
      method: 'ui/notifications/size-changed',
      params: { width: Math.ceil(box.width), height: Math.ceil(box.height) },
    });
  }).observe(document.documentElement);
  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'gridfinity-plan-map', version: '1.0.0' },
    appCapabilities: { availableDisplayModes: ['inline'] },
  })
    .then((result) => {
      theme(result && result.hostContext);
      post({ method: 'ui/notifications/initialized', params: {} });
    })
    .catch(() => {});
})();
`;

const STYLE = `
html { color-scheme: light dark; }
body {
  margin: 0;
  padding: 12px;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: var(--font-text-sm-size, 14px);
  color: var(--color-text-primary, #18181b);
  background: var(--color-background-primary, #ffffff);
}
html[data-theme='dark'] body {
  color: var(--color-text-primary, #fafafa);
  background: var(--color-background-primary, #18181b);
}
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h1 { margin: 0; font-size: 1em; font-weight: 600; overflow-wrap: anywhere; }
#map { margin-top: 10px; padding: 8px; border-radius: var(--border-radius-md, 8px); background: #ffffff; }
#map svg { display: block; width: 100%; height: auto; max-height: 420px; font-family: system-ui, sans-serif; }
#map:empty { display: none; }
button {
  flex: none;
  padding: 6px 12px;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid var(--color-border-primary, #a1a1aa);
  border-radius: var(--border-radius-md, 8px);
  cursor: pointer;
}
button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
`;

export const PLAN_APP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drawer plan</title>
<style>${STYLE}</style>
</head>
<body>
<header><h1 id="title"></h1><button id="open" type="button" hidden>Open in the Layout Tool</button></header>
<div id="map"></div>
<script>${PLAN_APP_SCRIPT}</script>
</body>
</html>
`;

/** The view that a host with MCP Apps draws for a `plan_layout` result. */
export function registerPlanApp(server: McpServer): void {
  server.registerResource(
    'plan-map',
    PLAN_APP_URI,
    {
      title: 'Drawer plan',
      description: 'The drawer map of a plan_layout result, for a host that shows MCP Apps.',
      mimeType: PLAN_APP_MIME,
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: PLAN_APP_MIME, text: PLAN_APP_HTML }] })
  );
}
