import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';

const importLayoutLink = vi.hoisted(() => vi.fn());
const clearSharedLayoutFromURL = vi.hoisted(() => vi.fn());

// The importer reads the URL once at module load, so the layout link must be in
// place before the module is imported. The decoder loads on demand.
vi.mock('@/core/storage', () => ({
  getSharedLayoutFromURL: vi.fn(() => null),
  getPlanLinkFromURL: vi.fn(() => null),
  getLayoutLinkFromURL: vi.fn(() => 'v1.abc'),
  clearSharedLayoutFromURL,
  getCloudShareIdFromURL: vi.fn(() => null),
  clearCloudShareFromURL: vi.fn(),
  restoreSharedDesigns: vi.fn(),
}));

vi.mock('@/core/storage/layoutLinkImport', () => ({ importLayoutLink }));

vi.mock('@/i18n', () => ({ useTranslation: () => (key: string) => key }));

const { SharedLayoutImporter } = await import('./SharedLayoutImporter');

describe('SharedLayoutImporter with a layout link', () => {
  beforeEach(() => {
    resetAllStores();
    useLibraryStore.setState({ isLoaded: true });
  });

  it('opens the layout as a shared preview, not as a plan, and clears the address', async () => {
    importLayoutLink.mockResolvedValue({
      layout: createTestLayout({ name: 'Bit drawer' }),
      errors: [],
      leftOut: ['Tray'],
    });
    render(<SharedLayoutImporter />);
    await waitFor(() =>
      expect(useSharedPreviewStore.getState().sharedPreview?.layout.name).toBe('Bit drawer')
    );
    expect(importLayoutLink).toHaveBeenCalledWith('v1.abc', expect.any(Function));
    expect(useSharedPreviewStore.getState().sharedPreview?.source).toBeUndefined();
    expect(clearSharedLayoutFromURL).toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('layouts.designsLeftOut');
  });
});
