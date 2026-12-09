import type { McpServer } from '@modelcontextprotocol/server';
import { APP_VIEW_MIME, appViewHtml, appViewScript } from './appView.js';
import type { AppView } from './appView.js';

export const PLAN_APP_URI = 'ui://gridfinity-layout-tool/plan-map';
export const PLAN_APP_MIME = APP_VIEW_MIME;
/** The key of the map in the `_meta` of a `plan_layout` result. */
export const PLAN_APP_META = 'gridfinitylayouttool.com/planMap';

const VIEW: AppView = {
  name: 'gridfinity-plan-map',
  pageTitle: 'Drawer plan',
  metaKey: PLAN_APP_META,
  titleField: 'title',
  pictureLabel: 'The drawer from above, with its front at the bottom',
  openLabel: 'Open in the Layout Tool',
};

export const PLAN_APP_SCRIPT = appViewScript(VIEW);
export const PLAN_APP_HTML = appViewHtml(VIEW);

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
