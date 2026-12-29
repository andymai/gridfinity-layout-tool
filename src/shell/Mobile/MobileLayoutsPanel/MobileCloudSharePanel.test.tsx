import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { MobileCloudSharePanel } from './MobileCloudSharePanel';
import { resetAllStores } from '@/test/testUtils';
import { queueLibraryWrite, useLayoutStore, useLibraryStore } from '@/core/store';
import { createShare, updatePermission } from '@/core/api/share';
import { ok } from '@/core/result';
import * as cloudShareHook from '@/features/cloud-share/hooks/useCloudShare';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('@/core/api/share', () => ({
  createShare: vi.fn(),
  updatePermission: vi.fn(),
  deleteShare: vi.fn(),
}));

const baseHook = {
  status: 'idle' as const,
  result: null,
  error: null,
  existingShare: null,
  hasActiveShare: false,
  share: vi.fn().mockResolvedValue(undefined),
  updatePermission: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(false),
  copyUrl: vi.fn().mockResolvedValue(true),
  reset: vi.fn(),
};

describe('MobileCloudSharePanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    resetAllStores();
  });

  it('renders the cloud share sheet', () => {
    vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({ ...baseHook });
    render(<MobileCloudSharePanel layoutId="layout-1" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('calls share with the selected permission when the share button is clicked', () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({ ...baseHook, share });
    render(<MobileCloudSharePanel layoutId="layout-1" onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'share.shareToCloud' }));
    expect(share).toHaveBeenCalledWith('view');
  });

  it('changing the permission select updates the shared value', () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({ ...baseHook, share });
    render(<MobileCloudSharePanel layoutId="layout-1" onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('mobile.layouts.permission'), {
      target: { value: 'edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'share.shareToCloud' }));
    expect(share).toHaveBeenCalledWith('edit');
  });

  it('calls onClose when the cancel button is clicked', () => {
    const onClose = vi.fn();
    vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({ ...baseHook });
    render(<MobileCloudSharePanel layoutId="layout-1" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    {
      name: 'says that the link is copied when the clipboard took it',
      writeText: () => Promise.resolve(),
      copied: true,
      button: 'mobile.layouts.copyLinkAgain',
    },
    {
      name: 'offers the link without the copied text when the clipboard refused it',
      writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      copied: false,
      button: 'share.copyLink',
    },
  ])('$name', async ({ writeText, copied, button }) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { activeLayoutId } = useLibraryStore.getState().library;
    useLayoutStore.setState({ activeLayoutId });
    vi.mocked(createShare).mockResolvedValue(
      ok({
        id: 'share-1',
        url: 'https://example.test/l/share-1',
        deleteToken: 'token-1',
        permission: 'view',
      })
    );
    render(<MobileCloudSharePanel layoutId={activeLayoutId} onClose={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'share.shareToCloud' }));
    });

    expect(await screen.findByText('https://example.test/l/share-1')).toBeInTheDocument();
    expect(screen.queryByText('toast.linkCopied') !== null).toBe(copied);
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
  });

  describe('when a second tab changes the share', () => {
    const shared = {
      id: 'share-1',
      deleteToken: 'token-1',
      permission: 'view' as const,
      sharedAt: 1,
    };

    async function shareHere() {
      const { activeLayoutId } = useLibraryStore.getState().library;
      useLayoutStore.setState({ activeLayoutId });
      vi.mocked(createShare).mockResolvedValue(
        ok({ ...shared, url: 'https://example.test/l/share-1' })
      );
      render(<MobileCloudSharePanel layoutId={activeLayoutId} onClose={vi.fn()} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'share.shareToCloud' }));
      });
      expect(await screen.findByText('https://example.test/l/share-1')).toBeInTheDocument();
      return activeLayoutId;
    }

    it('does not show the old link when a different one is stored', async () => {
      const id = await shareHere();
      act(() => useLibraryStore.getState().setCloudShare(id, { ...shared, id: 'share-2' }));
      expect(screen.queryByText('https://example.test/l/share-1')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'share.copyLink' })).toBeInTheDocument();
    });

    it('does not say that the different link is copied after its permission changes', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.resolve() },
      });
      const id = await shareHere();
      expect(screen.getByText('toast.linkCopied')).toBeInTheDocument();
      act(() => useLibraryStore.getState().setCloudShare(id, { ...shared, id: 'share-2' }));
      vi.mocked(updatePermission).mockResolvedValue(
        ok({ id: 'share-2', url: 'https://example.test/l/share-2', permission: 'edit' })
      );

      await act(async () => {
        fireEvent.change(screen.getByLabelText('mobile.layouts.updatePermission'), {
          target: { value: 'edit' },
        });
      });

      expect(await screen.findByText('https://example.test/l/share-2')).toBeInTheDocument();
      expect(screen.queryByText('toast.linkCopied')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'share.copyLink' })).toBeInTheDocument();
    });

    it('does not show the old permission while another library write is ahead', async () => {
      const { library, setCloudShare } = useLibraryStore.getState();
      const id = library.activeLayoutId;
      act(() => setCloudShare(id, shared));
      vi.mocked(updatePermission).mockResolvedValue(
        ok({ id: 'share-1', url: 'https://example.test/l/share-1', permission: 'edit' })
      );
      render(<MobileCloudSharePanel layoutId={id} onClose={vi.fn()} />);
      const otherWrite = Promise.withResolvers<undefined>();
      const blocked = queueLibraryWrite(() => otherWrite.promise);

      await act(async () => {
        fireEvent.change(screen.getByLabelText('mobile.layouts.updatePermission'), {
          target: { value: 'edit' },
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(updatePermission).toHaveBeenCalled();
      expect(screen.getByText('mobile.layouts.shareUpdating')).toBeInTheDocument();
      expect(screen.queryByText('mobile.layouts.anyoneCanView')).not.toBeInTheDocument();

      await act(async () => {
        otherWrite.resolve(undefined);
        await blocked;
      });
      expect(await screen.findByText('mobile.layouts.anyoneCanEdit')).toBeInTheDocument();
      expect(screen.getByText('share.sharedSuccessfully')).toBeInTheDocument();
    });

    it('shows the new permission of the same link', async () => {
      const id = await shareHere();
      act(() => useLibraryStore.getState().setCloudShare(id, { ...shared, permission: 'edit' }));
      expect(screen.getByText('mobile.layouts.anyoneCanEdit')).toBeInTheDocument();
    });
  });
});
