import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { binId, designId, gridUnits, heightUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import { emitLinkedBinHeights, emitLinkedBinResize } from './linkedBinResize';
import { onSyncEvent } from './syncEventBus';
import type { BinResizedEvent } from './syncEventBus';

const linked = (id: string, design: string | undefined, height = 3): Bin =>
  createTestBin({
    id: binId(id),
    width: gridUnits(2),
    depth: gridUnits(1),
    height: heightUnits(height),
    ...(design === undefined ? {} : { linkedDesignId: designId(design) }),
  });

describe('linkedBinResize', () => {
  const heard = vi.fn<(event: BinResizedEvent) => void>();
  let stop: () => void;

  beforeEach(() => {
    heard.mockClear();
    stop = onSyncEvent<BinResizedEvent>('bin-resized', heard);
  });

  afterEach(() => {
    stop();
  });

  describe('emitLinkedBinResize', () => {
    it('names the bin, its design and both sizes', () => {
      emitLinkedBinResize(linked('a', 'tray'), { width: 3, depth: 1, height: 4 });
      expect(heard.mock.calls).toEqual([
        [
          {
            type: 'bin-resized',
            binId: 'a',
            linkedDesignId: 'tray',
            newDimensions: { width: 3, depth: 1, height: 4 },
            previousDimensions: { width: 2, depth: 1, height: 3 },
          },
        ],
      ]);
    });

    it('stays silent for a bin with no design', () => {
      emitLinkedBinResize(linked('a', undefined), { width: 3, depth: 1, height: 4 });
      expect(heard).not.toHaveBeenCalled();
    });

    it('stays silent when the size is the same', () => {
      emitLinkedBinResize(linked('a', 'tray'), { width: 2, depth: 1, height: 3 });
      expect(heard).not.toHaveBeenCalled();
    });
  });

  describe('emitLinkedBinHeights', () => {
    const heardOf = (): string[] => heard.mock.calls.map(([event]) => event.binId);

    it('tells each design once, and skips a bin with no design', () => {
      emitLinkedBinHeights(
        [
          linked('a', 'tray'),
          linked('b', 'tray'),
          linked('plain', undefined),
          linked('c', 'box'),
        ].map((bin) => ({ bin, height: 6 }))
      );
      expect(heardOf()).toEqual(['a', 'c']);
    });

    it('keeps the width and the depth of the bin', () => {
      emitLinkedBinHeights([{ bin: linked('a', 'tray'), height: 6 }]);
      expect(heard.mock.calls[0]?.[0].newDimensions).toEqual({ width: 2, depth: 1, height: 6 });
    });

    it('tells the design when only its second bin got another height', () => {
      emitLinkedBinHeights([
        { bin: linked('a', 'tray', 6), height: 6 },
        { bin: linked('b', 'tray', 3), height: 6 },
      ]);
      expect(heardOf()).toEqual(['b']);
    });
  });
});
