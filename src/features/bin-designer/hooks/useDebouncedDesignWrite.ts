import { useEffect, useState } from 'react';
import { registerOpenDesignFlush, trackDesignWrite } from './designSaveGate';

/** Resolves false when the edit did not reach storage. */
export type DesignWrite = () => Promise<boolean>;

export interface DebouncedDesignWrite {
  /** Takes the place of a write that has not started. `item` names what it stores. */
  readonly schedule: (item: string, write: DesignWrite) => void;
  /** Drops the write that has not started. */
  readonly cancel: () => void;
  /** Starts the waiting write now. */
  readonly flush: () => void;
}

export function createDebouncedDesignWrite(delayMs: number): DebouncedDesignWrite {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: { readonly item: string; readonly write: DesignWrite } | null = null;
  /** The end of the newest write of each item under way. */
  const running = new Map<string, Promise<void>>();
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
  };
  const flush = (): void => {
    const next = waiting;
    cancel();
    if (next === null) return;
    const { item, write } = next;
    // A write reads the record before it stores it, so two at once could store the older edit last.
    // A write that throws counts as one that failed.
    const stored = (running.get(item) ?? Promise.resolve()).then(write);
    const end = (): void => {
      if (running.get(item) === ended) running.delete(item);
    };
    const ended = stored.then(end, end);
    running.set(item, ended);
    trackDesignWrite(stored, item);
  };
  return {
    schedule: (item, write) => {
      cancel();
      waiting = { item, write };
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
