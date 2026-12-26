import { Component, Suspense, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import { captureException } from '@/shared/analytics/posthog';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';

interface Props {
  children: ReactNode;
  /** Which mount this guards, for telemetry. */
  readonly mountName: string;
  /** Stands in for a mount that the user can open, once it failed. */
  readonly fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Contains a failure in a lazy mount that renders no UI of its own.
 *
 * `<Suspense>` isolates such a mount while its chunk LOADS, but not if the
 * chunk never arrives: a rejected import propagates past Suspense to the
 * nearest error boundary, which for these mounts was the root one. So a
 * stale-deploy chunk miss on an invisible side-effect mount took the whole app
 * down with it, including for someone opening a shared layout link.
 *
 * Renders nothing on failure, matching what these mounts render when they
 * work, so the app degrades by losing that one side effect rather than
 * crashing. Still reports, under its own `boundary` tag so it stays
 * distinguishable from a real root crash. A chunk miss also starts a stale-bundle
 * recovery: rendering nothing hides it, so the user would never reach the
 * root boundary's Reload action.
 *
 * Only for mounts whose output is `null`. A dialog belongs in
 * {@link DialogMountBoundary}, and anything else that the user is meant to see in
 * {@link PanelErrorBoundary}, which offers a retry.
 */
export class BackgroundMountBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    captureException(error, {
      boundary: 'background-mount',
      mountName: this.props.mountName,
      componentStack: errorInfo.componentStack,
    });
    if (isChunkLoadError(error)) void recoverStaleBundle('background_mount_chunk_load');
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

interface DialogMountBoundaryProps {
  readonly children: ReactNode;
  readonly mountName: string;
  /** Shows while the chunk loads. */
  readonly loading?: ReactNode;
  /** Only for a dialog that stays mounted while it is closed. */
  readonly isOpen?: boolean;
  /** Closes the dialog. Without it, the message closes itself. */
  readonly onClose?: () => void;
}

/**
 * Loads a lazy dialog, and shows a message in its place when that fails. The
 * message offers a reload and no retry, because `React.lazy` remembers a
 * rejected import: opening the dialog again fails again.
 */
export function DialogMountBoundary({
  children,
  mountName,
  loading = null,
  isOpen = true,
  onClose,
}: DialogMountBoundaryProps) {
  const t = useTranslation();
  const [dismissed, setDismissed] = useState(false);
  return (
    <BackgroundMountBoundary
      mountName={mountName}
      fallback={
        <ConfirmDialog
          isOpen={isOpen && !dismissed}
          title={t('errorBoundary.heading')}
          message={t('errorBoundary.panelDescription')}
          confirmText={t('pwaUpdate.reload')}
          onConfirm={() =>
            void recoverStaleBundle(`dialog_chunk_load:${mountName}`, { force: true })
          }
          onCancel={onClose ?? (() => setDismissed(true))}
        />
      }
    >
      <Suspense fallback={loading}>{children}</Suspense>
    </BackgroundMountBoundary>
  );
}
