export interface SkewProtectionEnv {
  VERCEL_SKEW_PROTECTION_ENABLED?: string;
  VERCEL_DEPLOYMENT_ID?: string;
}

export interface SkewProtectionFetchOptions {
  fetchOptions?: { headers: [string, string][] };
}

export function skewProtectionFetchOptions(env: SkewProtectionEnv): SkewProtectionFetchOptions {
  const deploymentId = env.VERCEL_DEPLOYMENT_ID;
  if (env.VERCEL_SKEW_PROTECTION_ENABLED !== '1' || !deploymentId) return {};
  return { fetchOptions: { headers: [['x-deployment-id', deploymentId]] } };
}
