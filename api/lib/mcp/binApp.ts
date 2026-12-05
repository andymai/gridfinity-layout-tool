import type { McpServer } from '@modelcontextprotocol/server';
import { APP_VIEW_MIME, appViewHtml, appViewScript } from './appView.js';
import type { AppView } from './appView.js';

export const BIN_APP_URI = 'ui://gridfinity-layout-tool/bin-drawing';
/** The key of the drawing in the `_meta` of a `design_bin` result. */
export const BIN_APP_META = 'gridfinitylayouttool.com/binDrawing';

const VIEW: AppView = {
  name: 'gridfinity-bin-drawing',
  pageTitle: 'Bin design',
  metaKey: BIN_APP_META,
  titleField: 'name',
  pictureLabel: 'The bin from the top and from the front',
  openLabel: 'Open in the bin designer',
  note: 'A drawing from the settings. The button opens the 3D model.',
};

export const BIN_APP_SCRIPT = appViewScript(VIEW);
export const BIN_APP_HTML = appViewHtml(VIEW);

/** The view that a host with MCP Apps draws for a `design_bin` result. */
export function registerBinApp(server: McpServer): void {
  server.registerResource(
    'bin-drawing',
    BIN_APP_URI,
    {
      title: 'Bin design',
      description: 'The drawing of a design_bin result, for a host that shows MCP Apps.',
      mimeType: APP_VIEW_MIME,
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: APP_VIEW_MIME, text: BIN_APP_HTML }] })
  );
}
