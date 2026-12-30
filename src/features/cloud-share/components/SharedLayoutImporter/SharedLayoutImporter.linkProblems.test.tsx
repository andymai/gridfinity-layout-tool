import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { encodeLayoutForURL } from '@/core/storage';
import { heightUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

// The importer reads the address once, when its module loads.
async function openLink(hash: string): Promise<() => string[]> {
  window.history.replaceState(null, '', `/${hash}`);
  const { SharedLayoutImporter } = await import('./SharedLayoutImporter');
  const { useToastStore } = await import('@/core/store/toast');
  render(<SharedLayoutImporter />);
  return () => useToastStore.getState().toasts.map((toast) => toast.message);
}

const failedWith = (error: string): string[] => [
  `toast.sharedLayoutFailed:${JSON.stringify({ error })}`,
];

describe('SharedLayoutImporter with a link that does not open', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('@/core/storage/layoutLinkImport');
    vi.doUnmock('@/core/storage/planLinkImport');
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['a layout link', '#layout=v1.@@@'],
    ['a plan link', '#plan=v1.@@@'],
    ['a share link', '#share=@@@'],
    ['a share link that was cut off', `#share=${btoa('{"name":"Bit dra')}`],
  ])('says in the language of the reader that %s is damaged', async (_name, hash) => {
    const toasts = await openLink(hash);
    await waitFor(() => expect(toasts()).toEqual(failedWith('share.problem.malformed')));
    expect(window.location.hash).toBe('');
  });

  it('says in the language of the reader that a bin is too tall', async () => {
    const height = heightUnits(CONSTRAINTS.MAX_STORED_BIN_HEIGHT + 1);
    const layout = createTestLayout({ bins: [createTestBin({ layerId: STAGING_ID, height })] });
    const toasts = await openLink(`#share=${encodeLayoutForURL(layout)}`);
    await waitFor(() => expect(toasts()).toEqual(failedWith('share.problem.bin-too-tall')));
  });

  it.each([
    ['a layout link', '#layout=v1.abc'],
    ['a plan link', '#plan=v1.abc'],
  ])('says that the browser cannot open %s', async (_name, hash) => {
    vi.stubGlobal('DecompressionStream', undefined);
    const toasts = await openLink(hash);
    await waitFor(() => expect(toasts()).toEqual(failedWith('share.problem.unsupported')));
  });

  it.each([
    ['a layout link', '#layout=v1.abc', 'importLayoutLink', '@/core/storage/layoutLinkImport'],
    ['a plan link', '#plan=v1.abc', 'importPlanLink', '@/core/storage/planLinkImport'],
  ])('says that %s could not load', async (_name, hash, reader, module) => {
    vi.doMock(module, () => ({ [reader]: () => Promise.reject(new Error('offline')) }));
    const toasts = await openLink(hash);
    await waitFor(() => expect(toasts()).toEqual(failedWith('share.problem.not-loaded')));
  });
});
