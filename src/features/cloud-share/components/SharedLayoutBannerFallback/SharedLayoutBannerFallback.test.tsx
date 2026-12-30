import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { previewEdited } from '@/shared/utils/previewEdits';
import { isLinkClosed } from '@/features/cloud-share/utils/linkAtStart';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';
import { SharedLayoutBannerFallback } from './SharedLayoutBannerFallback';

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  reloadApp: vi.fn(),
}));

describe('SharedLayoutBannerFallback', () => {
  beforeEach(() => {
    resetAllStores();
    sessionStorage.clear();
    vi.mocked(reloadApp)
      .mockReset()
      .mockImplementation(async (_reason, options) => {
        options?.onReload?.();
        return true;
      });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('keeps the edits and the share link when the server does not answer', async () => {
    const actual = await vi.importActual<typeof StaleRecovery>('@/shared/pwa/staleRecovery');
    vi.mocked(reloadApp).mockImplementation(actual.reloadApp);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/l/abcdefghijkl/shared-drawer');
    const opened = createTestLayout({ name: 'Shared drawer' });
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(opened, 'Shared drawer', 'Ann', 'abcdefghijkl', 'view');
    useLayoutStore.setState({
      activeLayoutId: SHARED_PREVIEW_ID,
      layout: { ...opened, name: 'Mine' },
    });
    render(<SharedLayoutBannerFallback />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(previewEdited()).toBe(false);
    await vi.waitFor(() =>
      expect(useToastStore.getState().toasts).toMatchObject([
        { message: 'The server does not answer. Check your connection, then try again.' },
      ])
    );
    await vi.waitFor(() => expect(previewEdited()).toBe(true));
    expect(fetchMock).toHaveBeenCalledWith('/version.json', expect.anything());
    expect(window.location.pathname).toBe('/l/abcdefghijkl/shared-drawer');
    expect(isLinkClosed('abcdefghijkl')).toBe(false);

    vi.mocked(reloadApp).mockImplementation(async (_reason, options) => {
      options?.onReload?.();
      return true;
    });
    const agreed = useLayoutStore.getState().layout;
    void useToastStore.getState().toasts[0].action?.onClick();
    expect(reloadApp).toHaveBeenCalledTimes(2);
    expect(previewEdited()).toBe(false);
    expect(window.location.pathname).toBe('/');
    useLayoutStore.setState({ layout: { ...agreed, name: 'Mine, later' } });
    expect(previewEdited()).toBe(true);
  });

  it('leaves the link of another preview that opened before the reload', () => {
    window.history.replaceState(null, '', '/l/abcdefghijkl/shared-drawer');
    useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Shared drawer');
    render(<SharedLayoutBannerFallback />);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    vi.mocked(reloadApp).mockImplementation(async (_reason, options) => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Other');
      options?.onReload?.();
      return true;
    });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(window.location.pathname).toBe('/l/abcdefghijkl/shared-drawer');
  });

  it('names the open preview, and says before a reload that its changes will be lost', () => {
    useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Shared drawer');
    render(<SharedLayoutBannerFallback />);
    expect(screen.getByRole('alert')).toHaveTextContent('Viewing "Shared drawer"');

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    const question = screen.getByRole('dialog', { name: 'Discard shared layout?' });
    expect(question).toHaveTextContent('Any changes you made will be lost.');
    expect(reloadApp).not.toHaveBeenCalled();

    fireEvent.click(within(question).getByRole('button', { name: 'Keep viewing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reloadApp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(reloadApp).toHaveBeenCalledOnce();
  });

  it('leaves the share link before the reload, which would open the preview again', () => {
    window.history.replaceState(null, '', '/l/abcdefghijkl/shared-drawer');
    useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Shared drawer');
    let reloaded = '';
    vi.mocked(reloadApp).mockImplementation(async (_reason, options) => {
      options?.onReload?.();
      reloaded = window.location.pathname;
      return true;
    });
    render(<SharedLayoutBannerFallback />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep viewing' })
    );
    expect(window.location.pathname).toBe('/l/abcdefghijkl/shared-drawer');

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(reloaded).toBe('/');
  });

  it('keeps the discarded share closed when Back returns to it after the reload', () => {
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(createTestLayout(), 'Shared drawer', 'Ann', 'mnopqrstuvwx', 'view');
    render(<SharedLayoutBannerFallback />);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(isLinkClosed('mnopqrstuvwx')).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(isLinkClosed('mnopqrstuvwx')).toBe(true);
  });

  it('gives the edits up only once the person agrees, so the browser does not ask again', () => {
    const opened = createTestLayout({ name: 'Shared drawer' });
    useSharedPreviewStore.getState().setSharedLayoutPreview(opened, 'Shared drawer');
    useLayoutStore.setState({
      activeLayoutId: SHARED_PREVIEW_ID,
      layout: { ...opened, name: 'Mine' },
    });
    render(<SharedLayoutBannerFallback />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(previewEdited()).toBe(true);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reload' }));
    expect(previewEdited()).toBe(false);
  });

  it('shows nothing while people edit the shared layout together, as the banner does', () => {
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(createTestLayout(), 'Shared drawer', undefined, 'share', 'edit');
    const { container } = render(<SharedLayoutBannerFallback />);
    expect(container).toBeEmptyDOMElement();
  });
});
