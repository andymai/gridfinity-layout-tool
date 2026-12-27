import { useEffect, useState } from 'react';
import { inDesignOrder, registerOpenDesignFlush, trackDesignWrite } from './designSaveGate';

/** Resolves false when the edit did not reach storage. */
export type DesignWrite = () => Promise<boolean>;

export interface DesignWriteOptions {
  /** A second item that the write stores. */
  readonly alsoStores?: string;
  /**
   * Runs when the write takes its place in the order of its item, where nothing can
   * cancel it. From then on, an undo of its edit needs a write as well.
   */
  readonly onQueued?: () => void;
}

export interface DebouncedDesignWrite {
  /** Takes the place of the waiting write. `item` names what it stores. */
  readonly schedule: (item: string, write: DesignWrite, options?: DesignWriteOptions) => void;
  /** Drops the waiting write. */
  readonly cancel: () => void;
  /** Queues the waiting write now. */
  readonly flush: () => void;
}

export function createDebouncedDesignWrite(delayMs: number): DebouncedDesignWrite {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: {
    readonly item: string;
    readonly write: DesignWrite;
    readonly options: DesignWriteOptions;
  } | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
  };
  const flush = (): void => {
    const next = waiting;
    cancel();
    if (next === null) return;
    const { item, write, options } = next;
    options.onQueued?.();
    const items = options.alsoStores === undefined ? [item] : [item, options.alsoStores];
    trackDesignWrite(inDesignOrder(item, write), ...items);
  };
  return {
    schedule: (item, write, options = {}) => {
      cancel();
      waiting = { item, write, options };
      timer = setTimeout(flush, delayMs);
    },
    cancel,
    flush,
  };
}

/**
 * A debounced save that the save gate can hurry, and that still lands when the
 * designer closes: a read that follows the gate sees the edit.
 */
export function useDebouncedDesignWrite(delayMs: number): DebouncedDesignWrite {
  const [writer] = useState(() => createDebouncedDesignWrite(delayMs));
  useEffect(() => {
    const unregister = registerOpenDesignFlush(writer.flush);
    return () => {
      unregister();
      writer.flush();
    };
  }, [writer]);
  return writer;
}
