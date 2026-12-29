import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { bridgeManager } from '@/shared/generation/bridge';
import { boxStl } from '@/test/meshFixtures';
import { useLabelPlateExport, snapTextDepthToLayers } from './useLabelPlateExport';

vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: vi.fn(async () => true),
}));

describe('snapTextDepthToLayers', () => {
  it('snaps to whole layer multiples within the 1-layer..0.4mm band', () => {
    expect(snapTextDepthToLayers(0.4, 0.2)).toBeCloseTo(0.4);
    expect(snapTextDepthToLayers(0.35, 0.2)).toBeCloseTo(0.4);
    expect(snapTextDepthToLayers(0.25, 0.2)).toBeCloseTo(0.2);
    expect(snapTextDepthToLayers(1.5, 0.2)).toBeCloseTo(0.4);
    expect(snapTextDepthToLayers(0.05, 0.2)).toBeCloseTo(0.2);
    expect(snapTextDepthToLayers(0.3, 0.28)).toBeCloseTo(0.28);
  });

  it('tolerates a non-finite layer height', () => {
    expect(snapTextDepthToLayers(0.4, Number.NaN)).toBeCloseTo(0.4);
    expect(snapTextDepthToLayers(0.9, 0)).toBeCloseTo(0.4);
  });
});

describe('useLabelPlateExport', () => {
  beforeEach(() => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('derives no plates outside socket mode', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      },
    });
    const { result } = renderHook(() => useLabelPlateExport());
    expect(result.current.plates).toEqual([]);
  });

  it('derives one plate per socket with compartment text in socket mode', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 1,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          compartmentTexts: ['SCREWS', 'BOLTS'],
        },
      },
    });
    const { result } = renderHook(() => useLabelPlateExport());
    expect(result.current.plates).toEqual([
      { scope: 'compartment', compartmentId: 0, anchor: 'back', widthU: 1, text: 'SCREWS' },
      { scope: 'compartment', compartmentId: 1, anchor: 'back', widthU: 1, text: 'BOLTS' },
    ]);
  });

  // The designer's own plate download under-counted the same way the
  // whole-layout sheet did — one plate per compartment, two sockets per
  // compartment.
  it('derives a plate per edge when tabs sit on both edges', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 1,
        label: {
          ...DEFAULT_BIN_PARAMS.label,
          enabled: true,
          mode: 'socket',
          depth: 14,
          edges: 'both',
        },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          compartmentTexts: ['SCREWS', 'BOLTS'],
        },
      },
    });
    const { result } = renderHook(() => useLabelPlateExport());
    expect(result.current.plates.map((p) => `${p.text}:${'anchor' in p ? p.anchor : ''}`)).toEqual([
      'SCREWS:back',
      'SCREWS:front',
      'BOLTS:back',
      'BOLTS:front',
    ]);
  });

  it('cannot export without an active bridge', () => {
    const { result } = renderHook(() => useLabelPlateExport());
    expect(result.current.canExport).toBe(false);
  });

  describe('downloads the plates', () => {
    beforeEach(() => {
      vi.mocked(deliverExport).mockClear();
      useToastStore.setState({ toasts: [] });
      const label = {
        ...DEFAULT_BIN_PARAMS.label,
        enabled: true,
        mode: 'socket',
        depth: 14,
      } as const;
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, label } });
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    function renderWithPlates(data: ArrayBuffer) {
      const exportLabelPlates = async () => ({ data, faceGroups: [] });
      vi.spyOn(bridgeManager, 'get').mockReturnValue({ exportLabelPlates } as never);
      return renderHook(() => useLabelPlateExport()).result;
    }

    it.each(['stl', '3mf'] as const)('as %s with a fault only when accepted', async (format) => {
      const result = renderWithPlates(boxStl({ open: true }));
      expect(await act(() => result.current.downloadPlates(format, 'p'))).toBe(false);
      expect(deliverExport).not.toHaveBeenCalled();
      const [{ message, action }] = useToastStore.getState().toasts;
      expect(message).toMatch(/label plate has a fault/);

      await act(async () => action?.onClick());
      expect(vi.mocked(deliverExport).mock.calls).toEqual([[expect.any(Blob), `p.${format}`]]);

      expect(await act(() => result.current.downloadPlates(format, 'p'))).toBe(false);
    });

    it('keeps the warning of a fault for the open window', async () => {
      renderWithPlates(boxStl({ open: true }));
      const { result } = renderHook(() => useLabelPlateExport(() => true));
      const download = () => result.current.downloadPlates('stl');
      expect(await act(download)).toBe(false);
      expect(result.current.meshFault).toBe(true);
      expect(useToastStore.getState().toasts).toEqual([]);

      await act(async () => result.current.downloadAnyway(download));
      expect(deliverExport).toHaveBeenCalledTimes(1);
      expect(result.current.meshFault).toBe(false);

      expect(await act(download)).toBe(false);
      expect(result.current.meshFault).toBe(true);
      act(() => useDesignerStore.setState(({ params }) => ({ params: { ...params } })));
      expect(result.current.meshFault).toBe(false);
    });

    it.each([
      ['stl', false],
      ['3mf', false],
      ['step', true],
    ] as const)('as %s with no warning (open mesh: %s)', async (format, open) => {
      const result = renderWithPlates(boxStl({ open }));
      expect(await act(() => result.current.downloadPlates(format))).toBe(true);
      expect(deliverExport).toHaveBeenCalledTimes(1);
      expect(useToastStore.getState().toasts).toEqual([]);
    });
  });
});
