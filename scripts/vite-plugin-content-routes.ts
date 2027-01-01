import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Plugin } from 'vite';
import { CONTENT_HOME_LOCALES } from './contentRoutes';

// Mirror of vercel.json's content rewrites. The prod CDN serves the generated
// public/<slug>/index.html for these extensionless paths, but Vite's dev server
// has no equivalent — the SPA history fallback swallows them and returns the app
// shell instead. This dev-only middleware reproduces the rewrite so the Learn
// links resolve to the same static pages locally as they do in production.
const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

const SLUGS = [
  'what-is-gridfinity',
  'guide',
  'privacy',
  'terms',
  'gridfinity-generator',
  'gridfinity-bin-generator',
  'gridfinity-baseplate-generator',
  'gridfinity-calculator',
  'gridfinity-label-maker',
  'gridfinity-sizes',
  'gridfinity-tool-drawer',
  'gridfinity-kitchen-drawer',
  'gridfinity-software',
  'gridfinity-cutout-generator',
  'gridfinity-drawers',
  'gridfinity-ikea-alex',
  'gridfinity-milwaukee-packout',
  'gridfinity-ikea-kallax',
  'gridfinity-ikea-malm',
  'gridfinity-ikea-helmer',
  '3d-printed-drawer-organizer',
];

// Localized variants exist only for the original content set. privacy/terms are
// English-only, and calculator/tool-drawer/kitchen-drawer/software have no
// translations yet — so they are omitted from the localized rewrite (mirrors vercel.json).
const LOCALIZED_SLUGS = [
  'what-is-gridfinity',
  'guide',
  'gridfinity-generator',
  'gridfinity-bin-generator',
  'gridfinity-baseplate-generator',
  'gridfinity-sizes',
];
const LOCALES = ['de', 'fr', 'es', 'pt-BR', 'nl', 'sv', 'nb', 'uk', 'pl', 'zh-CN', 'cs', 'ko'];

const ROUTE = new RegExp(`^/(${SLUGS.join('|')})/?$`);
const LOCALIZED_ROUTE = new RegExp(`^/(${LOCALES.join('|')})/(${LOCALIZED_SLUGS.join('|')})/?$`);
const HOME_ROUTE = new RegExp(`^/(${CONTENT_HOME_LOCALES.join('|')})/?$`);

export function contentRoutesPlugin(): Plugin {
  return {
    name: 'content-routes-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];

        let file: string | null = null;
        const plain = ROUTE.exec(pathname) ?? HOME_ROUTE.exec(pathname);
        if (plain) {
          file = path.join(PUBLIC_DIR, plain[1], 'index.html');
        } else {
          const localized = LOCALIZED_ROUTE.exec(pathname);
          if (localized) {
            file = path.join(PUBLIC_DIR, localized[1], localized[2], 'index.html');
          }
        }

        if (!file || !existsSync(file)) {
          next();
          return;
        }

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(readFileSync(file));
      });
    },
  };
}
