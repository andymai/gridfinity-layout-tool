export const APP_VIEW_MIME = 'text/html;profile=mcp-app';

export interface AppView {
  /** The name that the view gives the host in the handshake. */
  readonly name: string;
  readonly pageTitle: string;
  /** The key of the picture in the `_meta` of the tool result. */
  readonly metaKey: string;
  /** The field of `structuredContent` that holds the title. */
  readonly titleField: string;
  /** What the picture shows, for a screen reader. */
  readonly pictureLabel: string;
  /** Plain text under the picture. */
  readonly note?: string;
}

// A host gives a view no network by default, so the page holds its style and its script.
// The host is the only party that the view talks to, and the browser sandbox holds the view,
// so the target origin of each message is open, as the MCP Apps specification shows.
const script = (view: AppView): string => `
(() => {
  const KEY = ${JSON.stringify(view.metaKey)};
  const TITLE = ${JSON.stringify(view.titleField)};
  const LABEL = ${JSON.stringify(view.pictureLabel)};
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
    title.textContent = typeof data[TITLE] === 'string' ? data[TITLE] : '';
    map.replaceChildren();
    if (picture && typeof picture.svg === 'string') {
      const parsed = new DOMParser().parseFromString(picture.svg, 'image/svg+xml');
      const root = parsed.documentElement;
      if (root.nodeName === 'svg' && !parsed.querySelector('script, foreignObject')) {
        root.setAttribute('role', 'img');
        root.setAttribute('aria-label', LABEL);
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
    appInfo: { name: ${JSON.stringify(view.name)}, version: '1.0.0' },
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
#note { margin: 8px 0 0; color: var(--color-text-secondary, #71717a); }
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

export const appViewScript = script;

/** One HTML page for a host with MCP Apps: a title, a picture from the result and an Open button. */
export const appViewHtml = (view: AppView): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${view.pageTitle}</title>
<style>${STYLE}</style>
</head>
<body>
<header><h1 id="title"></h1><button id="open" type="button" hidden>Open in the Layout Tool</button></header>
<div id="map"></div>
${view.note === undefined ? '' : `<p id="note">${view.note}</p>`}
<script>${script(view)}</script>
</body>
</html>
`;
