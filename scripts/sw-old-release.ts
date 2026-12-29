import { PRECACHE_PREFIX } from '../src/shared/pwa/cacheNames';
import { LAZY_FILE_URL } from './skew-protection';

export const MAX_OLD_FILES = 120;
export const MAX_DEPLOYMENTS = 14;

export function keepOldReleaseScript(deploymentId?: string): string {
  return `(() => {
  const keepNewest = async (cache, count) => {
    const keys = await cache.keys();
    for (const key of keys.slice(0, Math.max(0, keys.length - count))) await cache.delete(key);
  };

  const keepFiles = async () => {
    const kept = await caches.open('old-release-files');
    for (const name of await caches.keys()) {
      if (!name.startsWith(${JSON.stringify(PRECACHE_PREFIX)})) continue;
      const precache = await caches.open(name);
      for (const request of await precache.keys()) {
        const response = ${LAZY_FILE_URL}.test(request.url) && (await precache.match(request));
        if (response) await kept.put(request, response);
      }
    }
    await keepNewest(kept, ${MAX_OLD_FILES});
  };

  const keepDeployment = async (id) => {
    const deployments = await caches.open('deployments');
    await deployments.put('/' + id, new Response());
    await keepNewest(deployments, ${MAX_DEPLOYMENTS});
  };

  const deploymentId = ${JSON.stringify(deploymentId ?? null)};
  self.addEventListener('install', (event) => {
    event.waitUntil(
      Promise.allSettled([keepFiles(), deploymentId && keepDeployment(deploymentId)])
    );
  });
})();
`;
}

declare const caches: {
  match: (
    url: string,
    options: { cacheName: string; ignoreVary: boolean }
  ) => Promise<Response | undefined>;
};

export interface OldFilePlugin {
  cachedResponseWillBeUsed: (param: {
    request: Request;
    cachedResponse?: Response | null;
  }) => Promise<Response | undefined>;
}

export const fileOfOldRelease: OldFilePlugin = {
  cachedResponseWillBeUsed: async ({ request, cachedResponse }) =>
    cachedResponse ??
    caches.match(request.url, { cacheName: 'old-release-files', ignoreVary: true }),
};
