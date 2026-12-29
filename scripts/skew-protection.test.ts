import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  LAZY_FILE_URL,
  skewProtectionFetchOptions,
  skewProtectionOptions,
  type OtherReleasePlugin,
} from './skew-protection';

it.each([
  ['https://host.test/assets/year-abc.js', true],
  ['https://host.test/assets/year-abc.css', true],
  ['https://host.test/assets/clip-abc.mp4', false],
  ['https://host.test/docs/assets/page-abc.js', false],
])('LAZY_FILE_URL on %s is %s', (url: string, isLazyFile: boolean) => {
  expect(LAZY_FILE_URL.test(url)).toBe(isLazyFile);
});

describe('skewProtectionOptions', () => {
  const env = { VERCEL_SKEW_PROTECTION_ENABLED: '1', VERCEL_DEPLOYMENT_ID: 'dpl_test' };
  const request = { url: 'https://host.test/assets/main-new.js' };
  const newest = { status: 200 };

  function answerOfWorker(response: object, fetchFile: () => Promise<unknown>): Promise<unknown> {
    const source = String(skewProtectionOptions(env).plugins?.[0].fetchDidSucceed);
    const plugin = runInNewContext(`({ fetchDidSucceed: ${source} })`, {
      fetch: fetchFile,
    }) as OtherReleasePlugin;
    return plugin.fetchDidSucceed({ request, response } as never);
  }

  it('asks the newest deployment for a file that the named deployment does not have', async () => {
    const fetchFile = vi.fn().mockResolvedValue(newest);
    expect(await answerOfWorker({ status: 404 }, fetchFile)).toBe(newest);
    expect(fetchFile).toHaveBeenCalledExactlyOnceWith(request.url);
  });

  it('keeps the file of the named deployment', async () => {
    const response = { status: 200 };
    const fetchFile = vi.fn();
    expect(await answerOfWorker(response, fetchFile)).toBe(response);
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('keeps the 404 when the second request fails', async () => {
    const response = { status: 404 };
    const fetchFile = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await answerOfWorker(response, fetchFile)).toBe(response);
  });

  it('names the deployment, and does nothing without protection', () => {
    expect(skewProtectionOptions(env)).toMatchObject(skewProtectionFetchOptions(env));
    expect(skewProtectionOptions({})).toEqual({});
  });
});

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
