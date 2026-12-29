import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';

const { undoMock, historyState, recoverStaleBundleMock } = vi.hoisted(() => ({
  undoMock: vi.fn(),
  historyState: { canUndo: true },
  recoverStaleBundleMock: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  recoverStaleBundle: recoverStaleBundleMock,
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  captureException: vi.fn(),
}));

// Mock storage: the boundary now offers a non-destructive backup, not a wipe.
// Mock resolves with the real ExportResult shape ({ json, exported, skipped }).
vi.mock('@/core/storage', () => ({
  downloadArchive: vi
    .fn()
    .mockResolvedValue({ ok: true, value: { json: '{}', exported: 0, skipped: 0 } }),
}));

// Mock the library store the boundary reads imperatively. Minimal but
// correctly-shaped LayoutLibrary to avoid drift from the real type.
vi.mock('@/core/store/library', () => ({
  useLibraryStore: {
    getState: () => ({
      library: { version: '1.0', activeLayoutId: 'test-layout', settings: {}, entries: [] },
    }),
  },
}));

// Mock the undo history store. `historyState.canUndo` is mutable per test.
vi.mock('@/core/cqrs/undo/historyStore', () => ({
  useHistoryStore: { getState: () => ({ canUndo: historyState.canUndo, undo: undoMock }) },
}));

// Mock getStaticTranslation since it's not a hook
vi.mock('@/i18n', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    getStaticTranslation: (key: string) => {
      const translations: Record<string, string> = {
        'errorBoundary.heading': 'Something went wrong',
        'errorBoundary.description': 'An unexpected error occurred.',
        'errorBoundary.hint': 'Try again or download a backup.',
        'errorBoundary.tryAgain': 'Try again',
        'errorBoundary.undoLastChange': 'Undo last change',
        'errorBoundary.downloadBackup': 'Download backup',
        'errorBoundary.backupDone': 'Backup downloaded.',
        'errorBoundary.backupError': "Couldn't create a backup.",
        'errorBoundary.loadHeading': 'A part of the app did not load',
        'errorBoundary.loadHint': 'Check your connection, then reload.',
        'errorBoundary.noServer': 'The server does not answer.',
        'pwaUpdate.reload': 'Reload',
      };
      return translations[key] ?? key;
    },
  };
});

function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('Test error');
  return <div>Child content</div>;
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    historyState.canUndo = true;
    undoMock.mockClear();
    recoverStaleBundleMock.mockClear();
  });

  it('renders children when no error occurs', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={false} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Child content')).toBeInTheDocument();
  });

  it('renders fallback UI when child throws', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('displays the error message', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Test error')).toBeInTheDocument();
  });

  it('resets error state when Try Again is clicked', () => {
    let shouldThrow = true;
    const DynamicChild = () => {
      if (shouldThrow) throw new Error('Test error');
      return <div>Child content</div>;
    };

    const { rerender } = render(
      <ErrorBoundary>
        <DynamicChild />
      </ErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByText('Try again'));

    rerender(
      <ErrorBoundary>
        <DynamicChild />
      </ErrorBoundary>
    );
    expect(screen.getByText('Child content')).toBeInTheDocument();
  });

  it('offers a non-destructive backup instead of a reset', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Try again')).toBeInTheDocument();
    expect(screen.getByText('Download backup')).toBeInTheDocument();
    // The destructive wipe must not be reachable from the crash screen.
    expect(screen.queryByText(/reset app data/i)).not.toBeInTheDocument();
  });

  it('downloads a backup archive on Download Backup click', async () => {
    const { downloadArchive } = await import('@/core/storage');
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByText('Download backup'));
    expect(downloadArchive).toHaveBeenCalled();
  });

  it('confirms when the backup download succeeds', async () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByText('Download backup'));
    await vi.waitFor(() => expect(screen.getByText('Backup downloaded.')).toBeInTheDocument());
  });

  it('shows an error message when the backup fails', async () => {
    const { downloadArchive } = await import('@/core/storage');
    vi.mocked(downloadArchive).mockRejectedValueOnce(new Error('export failed'));

    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByText('Download backup'));
    await vi.waitFor(() =>
      expect(screen.getByText("Couldn't create a backup.")).toBeInTheDocument()
    );
  });

  it('offers Undo Last Change when the edit history has an undoable step', () => {
    historyState.canUndo = true;
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Undo last change')).toBeInTheDocument();
  });

  it('hides Undo Last Change when there is no undo history', () => {
    historyState.canUndo = false;
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    expect(screen.queryByText('Undo last change')).not.toBeInTheDocument();
  });

  it('reverts the last change and recovers the app on Undo click', () => {
    historyState.canUndo = true;
    let shouldThrow = true;
    const DynamicChild = () => {
      if (shouldThrow) throw new Error('Test error');
      return <div>Child content</div>;
    };

    const { rerender } = render(
      <ErrorBoundary>
        <DynamicChild />
      </ErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();

    // Simulate undo reverting the bad state that caused the crash.
    undoMock.mockImplementation(() => {
      shouldThrow = false;
    });
    fireEvent.click(screen.getByText('Undo last change'));
    expect(undoMock).toHaveBeenCalledTimes(1);

    rerender(
      <ErrorBoundary>
        <DynamicChild />
      </ErrorBoundary>
    );
    expect(screen.getByText('Child content')).toBeInTheDocument();
  });

  describe('stale-bundle chunk-load crash', () => {
    function ChunkChild({ shouldThrow = true }: { shouldThrow?: boolean }) {
      if (shouldThrow)
        throw new Error(
          'Failed to fetch dynamically imported module: https://x/assets/BaseplateLibraryModal-B9a2phkz.js'
        );
      return <div>Child content</div>;
    }

    it('offers Reload instead of a retry that would re-throw the same miss', () => {
      render(
        <ErrorBoundary>
          <ChunkChild />
        </ErrorBoundary>
      );
      expect(screen.getByText('Reload')).toBeInTheDocument();
      expect(screen.queryByText('Try again')).not.toBeInTheDocument();
    });

    it('hides Undo, which cannot fix a missing chunk', () => {
      historyState.canUndo = true;
      render(
        <ErrorBoundary>
          <ChunkChild />
        </ErrorBoundary>
      );
      expect(screen.queryByText('Undo last change')).not.toBeInTheDocument();
    });

    it('says that a part did not load', () => {
      render(
        <ErrorBoundary>
          <ChunkChild />
        </ErrorBoundary>
      );
      expect(screen.getByText('A part of the app did not load')).toBeInTheDocument();
      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    });

    it('says when the server does not answer, and Reload works again after that', async () => {
      recoverStaleBundleMock.mockResolvedValueOnce(false);
      render(
        <ErrorBoundary>
          <ChunkChild />
        </ErrorBoundary>
      );
      const reload = screen.getByRole('button', { name: 'Reload' });
      reload.focus();
      fireEvent.click(reload);
      fireEvent.click(reload);
      expect(recoverStaleBundleMock).toHaveBeenCalledOnce();
      expect(reload).toHaveAttribute('aria-disabled', 'true');
      expect(await screen.findByText('The server does not answer.')).toBeInTheDocument();
      expect(reload).toHaveAttribute('aria-disabled', 'false');
      expect(reload).toBeEnabled();
      expect(reload).toHaveFocus();

      fireEvent.click(reload);
      expect(recoverStaleBundleMock).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('The server does not answer.')).not.toBeInTheDocument();
      await vi.waitFor(() => expect(reload).toHaveAttribute('aria-disabled', 'false'));
    });

    it('forces a cache-dropping reload on Reload click', () => {
      render(
        <ErrorBoundary>
          <ChunkChild />
        </ErrorBoundary>
      );
      fireEvent.click(screen.getByText('Reload'));
      expect(recoverStaleBundleMock).toHaveBeenCalledWith('error_boundary_chunk_load', {
        force: true,
        dropWasmCache: true,
      });
    });
  });

  it('has aria-live assertive on error fallback for screen readers', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
  });
});
