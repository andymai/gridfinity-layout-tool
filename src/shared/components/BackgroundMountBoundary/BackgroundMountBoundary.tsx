import { Component, Suspense } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import { captureException } from '@/shared/analytics/posthog';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { isChunkLoadError, recoverStaleBundle, reloadApp } from '@/shared/pwa/staleRecovery';

interface Props {
  children: ReactNode;
  /** Which mount this guards, for telemetry. */
  readonly mountName: string;
  /** Shows while the chunk loads. */
  readonly loading?: ReactNode;
  /** Stands in for the mount once it failed. */
  readonly fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Loads a lazy mount, and contains its failure.
 *
 * `<Suspense>` isolates such a mount while its chunk LOADS, but not if the
 * chunk never arrives: a rejected import propagates past Suspense to the
 * nearest error boundary, which for these mounts was the root one. So a
 * stale-deploy chunk miss on an invisible side-effect mount took the whole app
 * down with it, including for someone opening a shared layout link.
 *
 * Renders nothing on failure, so the app degrades by losing that one part
 * rather than crashing. A `fallback` covers a part that must not go missing
 * unnoticed. Still reports, under its own `boundary` tag so it stays
 * distinguishable from a real root crash. A chunk miss also starts a stale-bundle
 * recovery: rendering nothing hides it, so the user would never reach the
 * root boundary's Reload action.
 *
 * Without a `fallback`, only for a mount whose output is `null`, or an extra
 * that the user can do without, such as a shortcut to something the app offers
 * elsewhere. A dialog belongs in {@link DialogMountBoundary}, and a panel in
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
    if (!isChunkLoadError(error)) return;
    if (this.props.fallback === undefined) {
      void recoverStaleBundle('background_mount_chunk_load', { offerRetry: true });
    } else {
      void recoverStaleBundle('background_mount_chunk_load');
    }
  }

  render() {
    const { children, loading = null, fallback } = this.props;
    return this.state.hasError ? fallback : <Suspense fallback={loading}>{children}</Suspense>;
  }
}

interface LoadFailureDialogProps {
  readonly isOpen: boolean;
  /** Which failure led to the reload, for telemetry. */
  readonly reason: string;
  readonly onClose: () => void;
}

/**
 * The message in place of a dialog whose file did not load. It offers a reload
 * and no retry, because `React.lazy` remembers a rejected import: opening the
 * dialog again fails again.
 */
export function LoadFailureDialog({ isOpen, reason, onClose }: LoadFailureDialogProps) {
  const t = useTranslation();
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title={t('errorBoundary.heading')}
      message={t('errorBoundary.panelDescription')}
      confirmText={t('pwaUpdate.reload')}
      onConfirm={() => reloadApp(reason)}
      onCancel={onClose}
    />
  );
}

interface DialogMountBoundaryProps {
  readonly children: ReactNode;
  readonly mountName: string;
  /** Shows while the chunk loads. */
  readonly loading?: ReactNode;
  /** Only for a dialog that stays mounted while it is closed. */
  readonly isOpen?: boolean;
  readonly onClose: () => void;
}

/** Loads a lazy dialog, and shows {@link LoadFailureDialog} in its place when that fails. */
export function DialogMountBoundary({
  children,
  mountName,
  loading,
  isOpen = true,
  onClose,
}: DialogMountBoundaryProps) {
  return (
    <BackgroundMountBoundary
      mountName={mountName}
      loading={loading}
      fallback={
        <LoadFailureDialog
          isOpen={isOpen}
          reason={`dialog_chunk_load:${mountName}`}
          onClose={onClose}
        />
      }
    >
      {children}
    </BackgroundMountBoundary>
  );
}
