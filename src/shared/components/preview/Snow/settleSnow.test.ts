import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleSnow } from './settleSnow';
import type { SnowField } from './snowField';

const NONE = new Float32Array(0);
const FIELD: SnowField = {
  layers: [],
  floor: { grid: { cell: 1, nx: 0, ny: 0, ox: 0, oy: 0 }, top: NONE, depth: NONE, late: NONE },
  half: [1, 1],
  center: [0, 0],
  floorZ: 0,
};

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { data: SnowField | null }) => void) | null = null;
  onerror: ((event: { preventDefault: () => void }) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
}

describe('settleSnow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('answers once and ends its worker', () => {
    vi.stubGlobal('Worker', FakeWorker);
    const onField = vi.fn();
    settleSnow(new Float32Array(9), onField);
    FakeWorker.last.onmessage?.({ data: FIELD });
    expect(onField).toHaveBeenCalledExactlyOnceWith(FIELD);
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  it('stays silent about a failure, so snow only falls', () => {
    vi.stubGlobal('Worker', FakeWorker);
    const onField = vi.fn();
    const preventDefault = vi.fn();
    settleSnow(new Float32Array(9), onField);
    FakeWorker.last.onerror?.({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(onField).not.toHaveBeenCalled();
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  it('ends its worker when it is stopped', () => {
    vi.stubGlobal('Worker', FakeWorker);
    settleSnow(new Float32Array(9), vi.fn())();
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  it('does nothing without workers', () => {
    vi.stubGlobal('Worker', undefined);
    expect(() => settleSnow(new Float32Array(9), vi.fn())()).not.toThrow();
  });
});
