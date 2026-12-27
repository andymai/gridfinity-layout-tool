/**
 * Restore Domain Events
 */

import type { BaseDomainEvent } from '../types';

export type LayoutRestoredEvent = BaseDomainEvent<
  'layout.restored',
  {
    readonly direction: 'undo' | 'redo';
    /** The undo step that was taken back or run again. Absent when several were rolled back. */
    readonly step?: number;
  }
>;

export type RestoreEvent = LayoutRestoredEvent;
