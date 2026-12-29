import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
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
    vi.mocked(reloadApp).mockReset();
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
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
    vi.mocked(reloadApp).mockImplementation(() => {
      reloaded = window.location.pathname;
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
