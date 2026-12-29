import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { keepOldReleaseScript } from './sw-old-release';

export const STORED_COPY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const SERVER_WAIT_MS = 3000;

export interface OldCopyOptions {
  readonly buildTime: number;
  readonly denylist: readonly RegExp[];
  readonly deploymentId?: string;
}

export function oldCopyScript(
  { buildTime, denylist, deploymentId }: OldCopyOptions,
  entryUrl: string
): string {
  return `${keepOldReleaseScript(deploymentId)}(() => {
  const denylist = [${denylist.join(', ')}];

  const openPage = (request) => {
    const answer = fetch(request);
    const newest = answer.then((response) => (response.ok ? response : null), () => null);
    const timeout = new Promise((resolve) => setTimeout(resolve, ${SERVER_WAIT_MS}, null));
    return Promise.race([newest, timeout]).then(
      (page) =>
        page ||
        caches
          .match('/index.html', { ignoreSearch: true, ignoreVary: true })
          .catch(() => {
            // Without a readable stored page, the page waits for the server.
          })
          .then((stored) => stored || answer)
    );
  };

  self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.mode !== 'navigate' || request.method !== 'GET') return;
    if (Date.now() - ${buildTime} <= ${STORED_COPY_MAX_AGE_MS}) return;
    const { pathname } = new URL(request.url);
    if (denylist.some((pattern) => pattern.test(pathname))) return;
    event.stopImmediatePropagation();
    event.respondWith(openPage(request));
  });

  self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'GET_VERSION') {
      event.ports[0].postMessage(${JSON.stringify(entryUrl)});
    }
  });
})();
`;
}

export interface OldCopyFile {
  readonly url: string;
  readonly plugin: Plugin;
}

export function oldCopyFile(options: OldCopyOptions): OldCopyFile {
  const hash = createHash('sha256').update(oldCopyScript(options, '')).digest('hex').slice(0, 8);
  const fileName = `assets/sw-old-copy-${hash}.js`;
  return {
    url: `/${fileName}`,
    plugin: {
      name: 'gridfinity:sw-old-copy',
      apply: 'build',
      generateBundle(_options, bundle) {
        const entry = Object.values(bundle).find((file) => file.type === 'chunk' && file.isEntry);
        if (!entry) this.error('The build has no entry file for the service worker to name.');
        const source = oldCopyScript(options, `/${entry.fileName}`);
        this.emitFile({ type: 'asset', fileName, source });
      },
    },
  };
}
