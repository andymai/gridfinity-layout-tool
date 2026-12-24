import { describe, expect, it } from 'vitest';
import { skewProtectionFetchOptions } from './skew-protection';

describe('skewProtectionFetchOptions', () => {
  it('names the deployment when protection is on and the ID is set', () => {
    expect(
      skewProtectionFetchOptions({
        VERCEL_SKEW_PROTECTION_ENABLED: '1',
        VERCEL_DEPLOYMENT_ID: 'dpl_test',
      })
    ).toEqual({ fetchOptions: { headers: [['x-deployment-id', 'dpl_test']] } });
  });

  it.each([undefined, '', '0', 'true'])(
    'returns nothing when the protection flag is %s',
    (flag: string | undefined) => {
      expect(
        skewProtectionFetchOptions({
          VERCEL_SKEW_PROTECTION_ENABLED: flag,
          VERCEL_DEPLOYMENT_ID: 'dpl_test',
        })
      ).toEqual({});
    }
  );

  it.each([undefined, ''])(
    'returns nothing when the deployment ID is %s',
    (id: string | undefined) => {
      expect(
        skewProtectionFetchOptions({
          VERCEL_SKEW_PROTECTION_ENABLED: '1',
          VERCEL_DEPLOYMENT_ID: id,
        })
      ).toEqual({});
    }
  );
});
