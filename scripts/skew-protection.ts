export interface SkewProtectionEnv {
  VERCEL_SKEW_PROTECTION_ENABLED?: string;
  VERCEL_DEPLOYMENT_ID?: string;
}

/**
 * The files that a lazy part loads. The `//host` prefix keeps out /docs/assets/: docs
 * pages are in the service worker's scope, and their chunks would evict the app's.
 */
export const LAZY_FILE_URL = /\/\/[^/]+\/assets\/.*\.(?:js|css)$/;

export interface SkewProtectionFetchOptions {
  fetchOptions?: { headers: [string, string][] };
}

export function skewProtectionFetchOptions(env: SkewProtectionEnv): SkewProtectionFetchOptions {
  const deploymentId = env.VERCEL_DEPLOYMENT_ID;
  if (env.VERCEL_SKEW_PROTECTION_ENABLED !== '1' || !deploymentId) return {};
  return { fetchOptions: { headers: [['x-deployment-id', deploymentId]] } };
}

export interface NewestFilePlugin {
  fetchDidSucceed: (param: { request: Request; response: Response }) => Promise<Response>;
}

declare const caches: {
  open: (name: string) => Promise<{ keys: () => Promise<{ url: string }[]> }>;
};

declare const self: { ownDeploymentId?: string | null };

const fileOfOtherReleaseAfter404: NewestFilePlugin = {
  fetchDidSucceed: async ({ request, response }) => {
    if (response.status !== 404) return response;
    try {
      const newest = await fetch(request.url);
      if (newest.status !== 404) return newest;
      const deployments = await (await caches.open('deployments')).keys();
      for (const { url } of deployments.reverse()) {
        const id = new URL(url).pathname.slice(1);
        if (id === self.ownDeploymentId) continue;
        const headers = { 'x-deployment-id': id };
        const old = await fetch(request.url, { headers, cache: 'reload' });
        if (old.status === 200) return old;
      }
    } catch {
      /* The page recovers from the 404, which says more than a network error. */
    }
    return response;
  },
};

export interface SkewProtectionOptions extends SkewProtectionFetchOptions {
  plugins?: NewestFilePlugin[];
}

export function skewProtectionOptions(env: SkewProtectionEnv): SkewProtectionOptions {
  const options = skewProtectionFetchOptions(env);
  return options.fetchOptions ? { ...options, plugins: [fileOfOtherReleaseAfter404] } : {};
}
