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
