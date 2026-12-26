import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { captureException } from '@/shared/analytics/posthog';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';
import { BackgroundMountBoundary, DialogMountBoundary } from './BackgroundMountBoundary';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';

vi.mock('@/shared/analytics/posthog', () => ({
  captureException: vi.fn(),
}));

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  recoverStaleBundle: vi.fn().mockResolvedValue(true),
}));

function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('error loading dynamically imported module: /assets/x.js');
  return <div>side effect ran</div>;
}

describe('BackgroundMountBoundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders children when the mount loads', () => {
    render(
      <BackgroundMountBoundary mountName="BaseplateLibraryInitMount">
        <ThrowingChild shouldThrow={false} />
      </BackgroundMountBoundary>
    );
    expect(screen.getByText('side effect ran')).toBeInTheDocument();
  });

  it('renders nothing when the chunk fails, rather than propagating to the root', () => {
    const { container } = render(
      <BackgroundMountBoundary mountName="BaseplateLibraryInitMount">
        <ThrowingChild shouldThrow={true} />
      </BackgroundMountBoundary>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the surrounding app mounted', () => {
    render(
      <div>
        <BackgroundMountBoundary mountName="SyncSessionMount">
          <ThrowingChild shouldThrow={true} />
        </BackgroundMountBoundary>
        <span>app still here</span>
      </div>
    );
    expect(screen.getByText('app still here')).toBeInTheDocument();
  });

  it('reports under its own boundary tag so it is not read as a root crash', () => {
    render(
      <BackgroundMountBoundary mountName="SharedLayoutImporter">
        <ThrowingChild shouldThrow={true} />
      </BackgroundMountBoundary>
    );
    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ boundary: 'background-mount', mountName: 'SharedLayoutImporter' })
    );
  });

  it('starts a stale-bundle recovery for a chunk miss, which renders nothing to recover from', () => {
    render(
      <BackgroundMountBoundary mountName="SharedLayoutImporter">
        <ThrowingChild shouldThrow={true} />
      </BackgroundMountBoundary>
    );
    expect(recoverStaleBundle).toHaveBeenCalledWith('background_mount_chunk_load');
  });

  it('does not start a recovery for an error that is not a chunk miss', () => {
    function FaultyChild(): never {
      throw new Error('boom');
    }
    render(
      <BackgroundMountBoundary mountName="SyncSessionMount">
        <FaultyChild />
      </BackgroundMountBoundary>
    );
    expect(recoverStaleBundle).not.toHaveBeenCalled();
  });
});

describe('DialogMountBoundary', () => {
  const heading = { name: 'Something went wrong' };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  function renderFailed(props: { isOpen?: boolean; onClose?: () => void }) {
    const mount = (isOpen = props.isOpen) => (
      <DialogMountBoundary mountName="HelpModal" isOpen={isOpen} onClose={props.onClose}>
        <ThrowingChild shouldThrow={true} />
      </DialogMountBoundary>
    );
    const { rerender } = render(mount());
    return { setOpen: (isOpen: boolean) => rerender(mount(isOpen)) };
  }

  it('shows the loading state until the dialog arrives', () => {
    const Pending = lazyWithRetry(() => new Promise<never>(() => {}));
    render(
      <DialogMountBoundary mountName="HelpModal" loading={<p>loading</p>}>
        <Pending />
      </DialogMountBoundary>
    );
    expect(screen.getByText('loading')).toBeInTheDocument();
  });

  it('starts a stale-bundle recovery by itself, and one past the guard from Reload', () => {
    const onClose = vi.fn();
    renderFailed({ onClose });
    expect(recoverStaleBundle).toHaveBeenCalledExactlyOnceWith('background_mount_chunk_load');

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(recoverStaleBundle).toHaveBeenLastCalledWith('dialog_chunk_load:HelpModal', {
      force: true,
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the message of a dialog that is always mounted for when it is open', () => {
    const { setOpen } = renderFailed({ isOpen: false, onClose: vi.fn() });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    setOpen(true);
    expect(screen.getByRole('dialog', heading)).toBeInTheDocument();
  });

  it('hides the message on Cancel for a part that nothing can close', () => {
    renderFailed({});
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', heading)).not.toBeInTheDocument();
  });
});
