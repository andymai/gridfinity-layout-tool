import { describe, expect, it, vi } from 'vitest';
import { inDesignOrder } from './designSaveGate';

describe('inDesignOrder', () => {
  it('runs the writes of one design one after the other, also after one that failed', async () => {
    let failFirst: (reason: Error) => void = () => {};
    const first = inDesignOrder('design:1', () => new Promise((_, fail) => (failFirst = fail)));
    const second = vi.fn(async () => 'second');
    const other = vi.fn(async () => 'other');
    const stored = inDesignOrder('design:1', second);
    expect(await inDesignOrder('design:2', other)).toBe('other');
    expect(second).not.toHaveBeenCalled();

    failFirst(new Error('quota'));
    await expect(first).rejects.toThrow('quota');
    expect(await stored).toBe('second');
  });

  it('starts at once when nothing of the design is being written', () => {
    const write = vi.fn(async () => true);
    void inDesignOrder('design:3', write);
    expect(write).toHaveBeenCalledOnce();
  });
});
