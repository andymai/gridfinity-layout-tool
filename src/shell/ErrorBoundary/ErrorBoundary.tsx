import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Button } from '@/design-system';
import { captureException } from '@/shared/analytics/posthog';
import { downloadArchive } from '@/core/storage';
import { isOk } from '@/core/result';
import { useLibraryStore } from '@/core/store/library';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { getStaticTranslation } from '@/i18n';

interface Props {
  children: ReactNode;
}

type BackupState = 'idle' | 'working' | 'done' | 'error';

interface State {
  hasError: boolean;
  error: Error | null;
  backupState: BackupState;
  /** Whether the layout edit history had an undoable step when the error was caught. */
  canUndo: boolean;
  reloadState: 'idle' | 'working' | 'noServer';
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      backupState: 'idle',
      canUndo: false,
      reloadState: 'idle',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    // Read undo availability imperatively (store lives outside the React tree).
    // Guarded because an early-boot crash may run this before the store exists,
    // and getDerivedStateFromError must never throw.
    let canUndo: boolean;
    try {
      canUndo = useHistoryStore.getState().canUndo;
    } catch {
      canUndo = false;
    }
    return { hasError: true, error, canUndo };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    captureException(error, {
      boundary: 'root',
      componentStack: errorInfo.componentStack,
    });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, backupState: 'idle', canUndo: false });
  };

  // A stale-bundle chunk-load crash can't be re-rendered away: React.lazy caches
  // the rejected import, so `handleReset` would only re-throw it. The escape is to
  // drop the precache, unregister the SW, and reload onto the current build. The
  // automatic recovery is one-shot per session and may already be spent (it ran on
  // the first miss), so this user-initiated reload forces past that guard.
  handleReloadForUpdate = () => {
    if (this.state.reloadState === 'working') return;
    this.setState({ reloadState: 'working' });
    void recoverStaleBundle('error_boundary_chunk_load', {
      force: true,
      dropWasmCache: true,
    }).then((started) => this.setState({ reloadState: started ? 'idle' : 'noServer' }));
  };

  // `undo()` dispatches synchronously, so the layout store is restored before
  // handleReset re-mounts the children. Recovers without a reload or data loss
  // when the crash came from the last edit (the change stays redoable).
  handleUndo = () => {
    try {
      useHistoryStore.getState().undo();
    } catch {
      // Fall through to a plain retry if undo itself throws.
    }
    this.handleReset();
  };

  // Intentionally no "reset" button on the crash screen — wiping data is
  // reachable only from Settings → Storage, behind a confirm.
  handleDownloadBackup = () => {
    this.setState({ backupState: 'working' });
    void downloadArchive(useLibraryStore.getState().library)
      .then((result) => this.setState({ backupState: isOk(result) ? 'done' : 'error' }))
      .catch(() => this.setState({ backupState: 'error' }));
  };

  render() {
    if (this.state.hasError) {
      const { backupState, canUndo, error, reloadState } = this.state;
      // A stale lazy-chunk import, not an app fault: offer a reload onto the
      // current build instead of a retry that would just re-throw the same miss.
      const isStaleBundle = isChunkLoadError(error);
      return (
        <div
          className="h-screen flex items-center justify-center bg-surface p-8"
          role="alert"
          aria-live="assertive"
        >
          <div className="max-w-lg text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-error-muted flex items-center justify-center">
              <svg
                className="w-8 h-8 text-error"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            <h1 className="text-xl font-semibold mb-2 text-content">
              {getStaticTranslation(
                isStaleBundle ? 'errorBoundary.loadHeading' : 'errorBoundary.heading'
              )}
            </h1>
            {isStaleBundle ? (
              <p className="text-content-secondary mb-6">
                {getStaticTranslation('errorBoundary.loadHint')}
              </p>
            ) : (
              <>
                <p className="text-content-secondary mb-2">
                  {getStaticTranslation('errorBoundary.description')}
                </p>
                <p className="text-sm text-content-tertiary mb-6">
                  {getStaticTranslation('errorBoundary.hint')}
                </p>
              </>
            )}
            {error && (
              <pre className="text-left text-xs rounded-lg p-3 mb-6 overflow-auto max-h-32 text-error bg-surface-elevated border border-stroke-subtle">
                {error.message}
              </pre>
            )}
            <div className="flex flex-wrap gap-3 justify-center">
              {isStaleBundle ? (
                <Button
                  variant="primary"
                  onClick={this.handleReloadForUpdate}
                  aria-disabled={reloadState === 'working'}
                >
                  {getStaticTranslation('pwaUpdate.reload')}
                </Button>
              ) : (
                <Button variant="secondary" onClick={this.handleReset}>
                  {getStaticTranslation('errorBoundary.tryAgain')}
                </Button>
              )}
              {!isStaleBundle && canUndo && (
                <Button variant="secondary" onClick={this.handleUndo}>
                  {getStaticTranslation('errorBoundary.undoLastChange')}
                </Button>
              )}
              <Button
                variant={isStaleBundle ? 'secondary' : 'primary'}
                onClick={this.handleDownloadBackup}
                disabled={backupState === 'working'}
              >
                {getStaticTranslation('errorBoundary.downloadBackup')}
              </Button>
            </div>
            {reloadState === 'noServer' && (
              <p className="text-sm text-error mt-4">
                {getStaticTranslation('errorBoundary.noServer')}
              </p>
            )}
            {backupState === 'done' && (
              <p className="text-sm text-success mt-4">
                {getStaticTranslation('errorBoundary.backupDone')}
              </p>
            )}
            {backupState === 'error' && (
              <p className="text-sm text-error mt-4">
                {getStaticTranslation('errorBoundary.backupError')}
              </p>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
