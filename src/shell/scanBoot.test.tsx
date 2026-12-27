// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import type * as ReactDomClient from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useSettingsStore } from '@/core/store/settings';
import { _resetActiveTranslations, _setLoadedEn, useTranslation } from '@/i18n/context';
import { runScanBoot } from '@/shell/scanBoot';

const seen = vi.hoisted((): string[] => []);
const roots = vi.hoisted((): Root[] => []);

vi.mock('react-dom/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactDomClient>();
  return {
    ...actual,
    createRoot: (...args: Parameters<typeof actual.createRoot>): Root => {
      const root = actual.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

vi.mock('@/features/scan-capture', () => ({
  getScanToken: () => 'token',
  isAssistantScanLink: () => false,
}));
vi.mock('@/features/scan-capture/components/ScanPage', () => ({
  ScanPage: () => {
    const text = useTranslation()('common.save');
    seen.push(text);
    return <p>{text}</p>;
  },
}));

describe('runScanBoot', () => {
  beforeEach(() => {
    seen.length = 0;
    _setLoadedEn(null);
    _resetActiveTranslations();
    document.body.innerHTML = '<div id="root"></div>';
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) root.unmount();
    // React's scheduler reads `window` once more after a commit. It queues that with
    // setImmediate, so this one runs after it and before the test environment goes.
    await new Promise((settled) => setImmediate(settled));
    vi.doUnmock('@/i18n/locales/de.json');
    useSettingsStore.getState().updateSetting('locale', 'auto');
  });

  it('shows the capture page in the saved language from its first render', async () => {
    useSettingsStore.getState().updateSetting('locale', 'de');
    runScanBoot();

    await waitFor(() => expect(document.querySelector('p')?.textContent).toBe('Speichern'));
    expect([...new Set(seen)]).toEqual(['Speichern']);
  });

  it('still shows the capture page when the language does not load', async () => {
    vi.doMock('@/i18n/locales/de.json', () => {
      throw new Error('Failed to load');
    });
    useSettingsStore.getState().updateSetting('locale', 'de');
    runScanBoot();

    await waitFor(() => expect(document.querySelector('p')).not.toBeNull());
  });
});
