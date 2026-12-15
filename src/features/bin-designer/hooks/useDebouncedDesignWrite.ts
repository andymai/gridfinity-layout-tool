import { useEffect, useState } from 'react';
import { registerOpenDesignFlush, trackDesignWrite } from './designSaveGate';

/** Resolves false when the edit did not reach storage. */
export type DesignWrite = () => Promise<boolean>;

export interface DebouncedDesignWrite {
  /** Takes the place of a write that has not started. */
  readonly schedule: (write: DesignWrite) => void;
  /** Drops the write that has not started. */
  readonly cancel: () => void;
  /** Starts the waiting write now. */
  readonly flush: () => void;
}

export function createDebouncedDesignWrite(delayMs: number): DebouncedDesignWrite {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: DesignWrite | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
  };
  const flush = (): void => {
    const write = waiting;
    cancel();
    // A write that throws counts as one that failed.
    if (write) trackDesignWrite(Promise.resolve().then(write));
  };
  return {
    schedule: (write) => {
      cancel();
      waiting = write;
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
