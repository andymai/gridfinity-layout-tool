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

export function protectedDeploymentId(env: SkewProtectionEnv): string | undefined {
  return env.VERCEL_SKEW_PROTECTION_ENABLED === '1' && env.VERCEL_DEPLOYMENT_ID
    ? env.VERCEL_DEPLOYMENT_ID
    : undefined;
}

export function skewProtectionFetchOptions(env: SkewProtectionEnv): SkewProtectionFetchOptions {
  const deploymentId = protectedDeploymentId(env);
  if (!deploymentId) return {};
  return { fetchOptions: { headers: [['x-deployment-id', deploymentId]] } };
}

export interface OtherReleasePlugin {
  fetchDidSucceed: (param: { request: Request; response: Response }) => Promise<Response>;
}

declare const caches: {
  open: (name: string) => Promise<{ keys: () => Promise<{ url: string }[]> }>;
};

const fileOfOtherReleaseAfter404: OtherReleasePlugin = {
  fetchDidSucceed: async ({ request, response }) => {
    if (response.status !== 404) return response;
    try {
      const newest = await fetch(request.url);
      if (newest.status !== 404) return newest;
      const deployments = await (await caches.open('deployments')).keys();
      for (const { url } of deployments.reverse()) {
        const headers = { 'x-deployment-id': new URL(url).pathname.slice(1) };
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
  plugins?: OtherReleasePlugin[];
}

export function skewProtectionOptions(env: SkewProtectionEnv): SkewProtectionOptions {
  const options = skewProtectionFetchOptions(env);
  return options.fetchOptions ? { ...options, plugins: [fileOfOtherReleaseAfter404] } : {};
}
