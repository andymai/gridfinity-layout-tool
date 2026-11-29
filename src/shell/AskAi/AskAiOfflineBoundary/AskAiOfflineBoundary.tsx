import { Component } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/design-system';
import { AskAiOffline } from '@/features/ask-ai/components/AskAiOffline';
import { isChunkLoadError } from '@/shared/pwa/staleRecovery';

export interface AskAiOfflineBoundaryProps {
  readonly variant: 'docked' | 'side' | 'overlay' | 'sheet';
  readonly onClose: () => void;
  /** The panel's code did not load offline: the next open needs a new loader. */
  readonly onOffline?: () => void;
  readonly children: ReactNode;
}

interface State {
  readonly error: Error | null;
  /** The error was a load of the panel's code without a connection. */
  readonly offlineMiss: boolean;
}

const offline = (): boolean => typeof navigator !== 'undefined' && !navigator.onLine;

/**
 * Offline, the panel's code may never have loaded: the reader gets a short
 * message in the panel's place, and the page does not reload onto nothing.
 * Every other error goes on to the panel's own boundary.
 */
export class AskAiOfflineBoundary extends Component<AskAiOfflineBoundaryProps, State> {
  state: State = { error: null, offlineMiss: false };

  // Decided once, as the error happens: a later render back online must not
  // turn the miss into an error that reloads the page.
  static getDerivedStateFromError(error: Error): State {
    return { error, offlineMiss: isChunkLoadError(error) && offline() };
  }

  private retry = (): void => {
    this.setState({ error: null, offlineMiss: false });
  };

  componentDidCatch(error: Error): void {
    if (isChunkLoadError(error) && offline()) this.props.onOffline?.();
  }

  render(): ReactNode {
    const { error, offlineMiss } = this.state;
    if (error === null) return this.props.children;
    if (!offlineMiss) throw error;
    const { variant, onClose } = this.props;
    return (
      <div
        className={cn(
          'h-full',
          (variant === 'docked' || variant === 'side') && 'w-[392px] border-l border-stroke-subtle',
          variant === 'overlay' && 'w-[400px] max-w-full'
        )}
      >
        <AskAiOffline onClose={onClose} onRetry={this.retry} touch={variant === 'sheet'} />
      </div>
    );
  }
}
