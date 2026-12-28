import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type * as Storage from '@/core/storage';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LocaleProvider } from '@/i18n';
import { _resetActiveTranslations } from '@/i18n/context';
import de from '@/i18n/locales/de.json';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import { createLayoutEntry, importArchive, restoreEmbeddedDesigns } from '@/core/storage';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { createTestLibrary, resetAllStores } from '@/test/testUtils';
import { LayoutManagerModal } from './LayoutManagerModal';

vi.unmock('@/i18n');

vi.mock('@/core/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof Storage>();
  const { err, storageQuotaExceeded } = await import('@/core/result');
  // The name is settled before storage runs, so the import can stop there.
  return {
    ...actual,
    createLayoutEntry: vi.fn().mockResolvedValue(err(storageQuotaExceeded())),
    restoreEmbeddedDesigns: vi.fn(actual.restoreEmbeddedDesigns),
    importArchive: vi.fn(),
  };
});

describe('LayoutManagerModal import name, through the real translator', () => {
  beforeEach(() => {
    vi.mocked(createLayoutEntry).mockClear();
    vi.mocked(restoreEmbeddedDesigns).mockClear();
    resetAllStores();
    useLibraryStore.setState({ library: createTestLibrary(), isLoaded: true });
  });

  afterEach(() => {
    _resetActiveTranslations();
  });

  it('adds the imported suffix in the active language', async () => {
    const layout = createDefaultLayout();
    layout.name = 'Werkbank';

    render(
      <LocaleProvider initialLocale="de">
        <LayoutManagerModal isOpen onClose={vi.fn()} />
      </LocaleProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: de['common.import'] }));
    fireEvent.change(screen.getByLabelText(de['layouts.layoutJson']), {
      target: { value: JSON.stringify(layout) },
    });
    fireEvent.click(await screen.findByRole('button', { name: de['layouts.importLayout'] }));

    await waitFor(() =>
      expect(createLayoutEntry).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Werkbank (importiert)' }),
        expect.anything(),
        expect.objectContaining({ name: 'Werkbank (importiert)' })
      )
    );
  });

  it('names the designs that the import of an archive leaves out', async () => {
    const layouts = [{ name: 'Mine', layout: createDefaultLayout() }];
    const _archive = {
      version: '1.0',
      exportedFrom: 'x',
      exportedAt: '2026-01-01',
      layoutCount: 1,
    };
    const result = { imported: 1, skipped: 0, errors: [], leftOut: ['Tray', 'Rack'] };
    vi.mocked(importArchive).mockResolvedValue({ result, library: createTestLibrary() });
    render(
      <LocaleProvider initialLocale="en">
        <LayoutManagerModal isOpen onClose={vi.fn()} />
      </LocaleProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Layout JSON'), {
      target: { value: JSON.stringify({ _archive, layouts }) },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Import All (1 layout)' }));
    await waitFor(() =>
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
        '2 designs could not be imported: Tray, Rack'
      )
    );
  });

  it('stores no layout and no design before it may leave an edited shared layout', async () => {
    const shared = createDefaultLayout();
    useSharedPreviewStore.getState().setSharedLayoutPreview(shared, 'Bench');
    const layout = { ...shared, name: 'Mine' };
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
    render(
      <LocaleProvider initialLocale="en">
        <LayoutManagerModal isOpen onClose={vi.fn()} />
      </LocaleProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Layout JSON'), {
      target: { value: JSON.stringify(createDefaultLayout()) },
    });

    for (const leave of [false, true]) {
      fireEvent.click(await screen.findByRole('button', { name: 'Import layout' }));
      await waitFor(() => expect(useSharedPreviewStore.getState().leaveQuestion).not.toBeNull());
      expect(createLayoutEntry).not.toHaveBeenCalled();
      expect(restoreEmbeddedDesigns).not.toHaveBeenCalled();
      await act(async () => useSharedPreviewStore.getState().leaveQuestion?.(leave));
    }
    await waitFor(() => expect(createLayoutEntry).toHaveBeenCalledOnce());
    expect(restoreEmbeddedDesigns).toHaveBeenCalledOnce();
    expect(useSharedPreviewStore.getState().leaveQuestion).toBeNull();
  });
});
