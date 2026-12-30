import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { offerPreviewAnswer, usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import type { ExportNotReady } from '@/shared/components/ExportDialog';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import type { BaseplateTiling } from '../types/tiling';
import { computeBaseplateTiling } from '../utils/splitPlanner';
import type { BaseplateExportBlock } from './useBaseplateExport';
import { usePlateNotReady } from './usePlateNotReady';

vi.mock('@/shared/pwa/staleRecovery', () => ({ reloadApp: vi.fn() }));

type Blocked = Exclude<ExportNotReady, 'waiting'>;

function blocked(block: BaseplateExportBlock): Blocked {
  const reason = renderHook(() => usePlateNotReady(block)).result.current;
  if (reason === null || reason === 'waiting') throw new Error(`No notice for ${block}`);
  return reason;
}
const labels = (block: BaseplateExportBlock): string[] =>
  (blocked(block).actions ?? []).map(({ label }) => label);

describe('usePlateNotReady', () => {
  afterEach(() => {
    useBaseplatePageStore.setState({ tiling: null });
    usePreviewAnswer.setState({ answer: null });
  });

  it('says nothing once the plate exports, and waits while it builds', () => {
    const reason = (block: BaseplateExportBlock | null): ExportNotReady | null =>
      renderHook(() => usePlateNotReady(block)).result.current;
    expect(reason(null)).toBeNull();
    expect(reason('loading')).toBe('waiting');
    expect(reason('building')).toBe('waiting');
  });

  it('gives the answers of a card from Ask AI', () => {
    offerPreviewAnswer({
      applyLabel: 'Apply all',
      apply: vi.fn(),
      discard: vi.fn(),
      focusChat: null,
    });
    expect(labels('preview')).toEqual(['Apply all', "Don't apply"]);
  });

  it('offers a reload only where one can help', () => {
    expect(labels('stopped')).toEqual(['Reload']);
    expect(labels('failed')).toEqual(['Reload']);
    expect(labels('unsupported')).toEqual([]);
    expect(labels('buildFailed')).toEqual([]);
  });

  describe('when a piece is larger than the bed', () => {
    const overBed = (isCustomSplit: boolean, isSplit = false): void => {
      const tiling: BaseplateTiling = {
        ...computeBaseplateTiling(
          { ...DEFAULT_BASEPLATE_PARAMS, width: 4, depth: 4, gridUnitMm: 42 } as never,
          256,
          256
        ),
        isCustomSplit,
        isSplit,
        bedOverages: [{ label: 'A1', overWidthMm: 79.5, overDepthMm: 0 }],
      };
      useBaseplatePageStore.setState({ tiling });
    };

    it('splits automatically again in place of the hand-made split', () => {
      const splitOverride = { cols: [gridUnits(4)], rows: [gridUnits(4)] };
      useLayoutStore.setState({
        layout: createTestLayout({
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, splitOverride },
        }),
      });
      overBed(true);
      const { message, actions } = blocked('overBed');
      expect(message).toBe('Too large for the print bed by 80 mm.');
      expect(actions?.map(({ label }) => label)).toEqual(['Split to fit the bed']);
      act(() => actions?.[0].onClick?.());
      expect(useLayoutStore.getState().layout.baseplateParams?.splitOverride).toBeUndefined();
    });

    it('names the piece only on a split plate, where its label shows', () => {
      overBed(true, true);
      expect(blocked('overBed').message).toBe('Piece A1: Too large for the print bed by 80 mm.');
    });

    it('offers no split where the automatic one is over already', () => {
      overBed(false);
      expect(labels('overBed')).toEqual([]);
    });
  });
});
