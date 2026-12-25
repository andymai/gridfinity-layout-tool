import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLabelTabsSection } from './useLabelTabsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { LABEL_SOCKET_STACK_RELIEF_MM } from '@/shared/constants/labelPlates';
import en from '@/i18n/locales/en';
import type { LabelTextOverflow } from '@/shared/types/generation';
import { labelTabInteriorDims, planLabelTabLayout } from '@/shared/utils/labelTabPlan';

/**
 * Default 3u lipped socketed bin's interior ceiling: wall (3×7 − SOCKET_HEIGHT)
 * less the lip's bottom taper. Derived from the live spec so a socket-depth
 * change re-flows these expectations rather than stranding them.
 */
const INTERIOR_CEILING_3U =
  3 * GRIDFINITY_SPEC.HEIGHT_UNIT - GRIDFINITY_SPEC.SOCKET_HEIGHT - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
/** The plane a click-in socket shelf settles to, sunk by the stacking relief. */
const RELIEVED_SHELF_3U = INTERIOR_CEILING_3U - LABEL_SOCKET_STACK_RELIEF_MM;

describe('useLabelTabsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
    });
  });

  it('toggleLabelTabs enables labels', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    // Default: disabled
    expect(result.current.state.label.enabled).toBe(false);

    act(() => {
      result.current.handlers.toggleLabelTabs();
    });

    expect(useDesignerStore.getState().params.label.enabled).toBe(true);
  });

  it('marks the text row of a compartment whose tab is off, and turns it back on', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          labelTabsOff: [null, true],
        },
      },
    });
    const { result } = renderHook(() => useLabelTabsSection());
    const tabOff = (id: number): boolean | undefined =>
      result.current.state.textRows.find((r) => r.index === id)?.tabOff;
    expect(tabOff(0)).toBeUndefined();
    expect(tabOff(1)).toBe(true);

    act(() => result.current.handlers.setCompartmentLabelTab(1, true));
    expect(useDesignerStore.getState().params.compartments.labelTabsOff).toBeUndefined();
    expect(tabOff(1)).toBeUndefined();
  });

  it('measures only the compartments that keep a tab when checking for collisions', () => {
    const withTabsOff = (labelTabsOff: (boolean | null)[] | undefined) =>
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          height: 8,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, edges: 'both', depth: 22 },
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 2,
            rows: 2,
            cells: [0, 1, 0, 2],
            ...(labelTabsOff ? { labelTabsOff } : {}),
          },
        },
      });

    withTabsOff(undefined);
    const before = renderHook(() => useLabelTabsSection());
    expect(before.result.current.state.tabsTooDeep).toBe(true);
    before.unmount();

    withTabsOff([null, true, true]);
    const { result } = renderHook(() => useLabelTabsSection());
    expect(result.current.state.tabsTooDeep).toBe(false);
    act(() => result.current.handlers.autoFixDimensions());
    expect(useDesignerStore.getState().params.label.depth).toBe(22);
    expect(useDesignerStore.getState().params.label.edges).toBe('both');
  });

  it('disabledReason set when style is slotted', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'slotted' },
    });

    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.meta.disabledReason).toBeDefined();
    expect(result.current.state.isUnavailable).toBe(true);
  });

  it('no disabledReason when style is standard', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.meta.disabledReason).toBeUndefined();
  });

  it('summary is undefined when labels disabled', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.meta.summary).toBeUndefined();
  });

  it('summary shows support and width when labels enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      },
    });

    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.meta.summary).toContain('Bracket');
    expect(result.current.meta.summary).toContain('100%');
  });

  it('setTabWidth updates label width', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    act(() => {
      result.current.handlers.setTabWidth(50);
    });

    expect(useDesignerStore.getState().params.label.width).toBe(50);
  });

  it('setTabAlignment updates label alignment', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    act(() => {
      result.current.handlers.setTabAlignment('center');
    });

    expect(useDesignerStore.getState().params.label.alignment).toBe('center');
  });

  it('disabledReason set when wall height sits exactly at the label-tab minimum', () => {
    // Socketed: wallHeight = height×heightUnitMm − SOCKET_HEIGHT. Tune the unit
    // so a 2u wall lands exactly on MIN_LABEL_TAB_HEIGHT, where the `<=` gate
    // still disables the tab.
    const heightUnitMm =
      (DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_HEIGHT + GRIDFINITY_SPEC.SOCKET_HEIGHT) / 2;
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, height: 2, heightUnitMm },
    });

    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.state.isUnavailable).toBe(true);
    expect(result.current.meta.disabledReason).toBeDefined();
  });

  it('no disabledReason when wall height clears the minimum (default 3u = 16mm)', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, height: 3 },
    });

    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.state.isUnavailable).toBe(false);
    expect(result.current.meta.disabledReason).toBeUndefined();
  });

  it('available at a low unit count when heightUnitMm makes the wall tall enough (#2422)', () => {
    // Reporter's case: gating is on physical wall height (mm), not unit count.
    // 2u × 20mm height unit, socketed → wallHeight = 2×20 − SOCKET_HEIGHT, well
    // above MIN_LABEL_TAB_HEIGHT (9mm). The old `height <= 2u` gate wrongly
    // disabled this tall-but-few-units bin.
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, height: 2, heightUnitMm: 20 },
    });

    const { result } = renderHook(() => useLabelTabsSection());

    expect(result.current.state.isUnavailable).toBe(false);
    expect(result.current.meta.disabledReason).toBeUndefined();
  });

  it('computes tab width in mm', () => {
    const { result } = renderHook(() => useLabelTabsSection());

    // Default: width=2, gridUnit=42, tolerance=0.5, wallThickness=1.2, 1 col, 100% width
    // outerW = 2*42 - 0.5 = 83.5, innerW = 83.5 - 2*1.2 = 81.1, cellW = 81.1
    expect(result.current.state.tabWidthMm).toBeGreaterThan(0);
  });

  it('measures the tab in a cavity that an overhang widens', () => {
    const { result } = renderHook(() => useLabelTabsSection());
    const readoutOf = (params: Partial<BinParams>) => {
      act(() => {
        useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, depth: 0.5, ...params } });
      });
      const { tabWidthMm, tabDepthMax } = result.current.state;
      return { tabWidthMm, tabDepthMax };
    };
    const overhang = { left: 0, right: 42, front: 0, back: 21 };
    const nominal = readoutOf({});
    const widened = readoutOf({ overhang });
    expect(widened).toEqual(readoutOf({ width: 3, depth: 1 }));
    expect(widened.tabDepthMax).toBeGreaterThan(nominal.tabDepthMax);
  });

  it('reports the narrowed width in socket mode, not the whole compartment', () => {
    // The readout used to hardcode 100% for socket mode because the builder
    // forced full-width tabs. Since the width applies there, so a
    // readout stuck at the compartment span would describe a shelf the
    // generator does not build.
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', width: 100 },
      },
    });
    const full = renderHook(() => useLabelTabsSection()).result.current.state.tabWidthMm;

    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', width: 50 },
      },
    });
    const half = renderHook(() => useLabelTabsSection()).result.current.state.tabWidthMm;

    // The readout rounds to 0.1mm, so allow that much slack.
    expect(Math.abs(half - full / 2)).toBeLessThanOrEqual(0.1);
  });

  describe('tab height', () => {
    it('heightIsExplicit is false by default and tabHeightMm falls back to the interior ceiling', () => {
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.heightIsExplicit).toBe(false);
      // Default bin: 3u × 7mm = 21mm minus the socket = wallHeight, minus the
      // lip's bottom taper — the builder's interiorHeight.
      expect(result.current.state.tabHeightMm).toBeCloseTo(INTERIOR_CEILING_3U);
    });

    it('tabHeightMm reflects the stacking relief in click-in socket mode', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, mode: 'socket', depth: 14 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      // Interior ceiling sunk by the click-in stacking relief.
      expect(result.current.state.tabHeightMm).toBeCloseTo(RELIEVED_SHELF_3U);
    });

    it('caps an explicit height at the relieved plane in click-in socket mode', () => {
      // The interior ceiling parks a plate right where the next bin up seats,
      // so the panel must read back the capped plane the builder cuts.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            mode: 'socket',
            depth: 14,
            height: INTERIOR_CEILING_3U,
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabHeightMm).toBeCloseTo(RELIEVED_SHELF_3U);
      expect(result.current.state.tabHeightMax).toBeCloseTo(RELIEVED_SHELF_3U);
      expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('setTabHeight writes the explicit value', () => {
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabHeight(15);
      });

      expect(useDesignerStore.getState().params.label.height).toBe(15);
    });

    it('tabHeightMin equals depth + 1 (gusset floor clearance)', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 12 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabHeightMin).toBe(13);
    });

    it('tabHeightMax never exceeds the interior ceiling even when depth + 1 would', () => {
      // 3u lipped bin → interior ceiling = wall − 0.7 lip taper. depth = 20mm
      // pushes the depth-derived floor (21) past the ceiling; max must stay
      // at the ceiling and min must collapse to it so the stepper can't
      // request a Z the builder rejects.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 20 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabHeightMax).toBeCloseTo(INTERIOR_CEILING_3U);
      expect(result.current.state.tabHeightMin).toBeCloseTo(INTERIOR_CEILING_3U);
    });

    it('setTabDepth clamps explicit height up when depth invalidates it', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 10, height: 12 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      // New depth 15 invalidates height 12 (gusset would have zero clearance).
      // depth + 1 = 16 exceeds the interior ceiling, so the lift caps.
      act(() => {
        result.current.handlers.setTabDepth(15);
      });

      expect(useDesignerStore.getState().params.label.depth).toBe(15);
      expect(useDesignerStore.getState().params.label.height).toBeCloseTo(INTERIOR_CEILING_3U);
    });

    it('setTabDepth caps height clamp at the interior ceiling (no out-of-range writes)', () => {
      // 3u lipped bin. Start with depth=10, height=11. Setting depth to 16
      // would naively clamp height to 17, which would exceed the interior
      // ceiling and silently make the builder drop the tab once depth is
      // reduced again. The cap keeps height ≤ the interior ceiling.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 10, height: 11 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabDepth(16);
      });

      expect(useDesignerStore.getState().params.label.depth).toBe(16);
      expect(useDesignerStore.getState().params.label.height).toBeCloseTo(INTERIOR_CEILING_3U);
    });

    describe('under an extra wall height', () => {
      // A 6u bin with a 4mm collar: the lip, and the interior ceiling under its
      // taper, rise by the collar.
      const nominalCeiling6u =
        6 * GRIDFINITY_SPEC.HEIGHT_UNIT -
        GRIDFINITY_SPEC.SOCKET_HEIGHT -
        GRIDFINITY_SPEC.LIP_SMALL_TAPER;
      const collaredCeiling6u = nominalCeiling6u + 4;
      const setCollared = (label: Partial<typeof DEFAULT_BIN_PARAMS.label>) =>
        useDesignerStore.setState({
          params: {
            ...DEFAULT_BIN_PARAMS,
            height: 6,
            extraWallHeightMm: 4,
            label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, ...label },
          },
        });

      it('offers and defaults to the ceiling under the raised lip', () => {
        setCollared({ followsExtraWallHeight: true });
        const { result } = renderHook(() => useLabelTabsSection());
        expect(result.current.state.tabHeightMm).toBeCloseTo(collaredCeiling6u);
        expect(result.current.state.tabHeightMax).toBeCloseTo(collaredCeiling6u);
        expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
      });

      it('counts the collar room when it decides a short bin can take tabs', () => {
        // 2u at 6mm leaves a 7.25mm wall, under the 9mm minimum, until the
        // 10mm collar adds room above it.
        const shortBin = { ...DEFAULT_BIN_PARAMS, height: 2, heightUnitMm: 6 };
        useDesignerStore.setState({ params: { ...shortBin, extraWallHeightMm: 10 } });
        const { result, rerender } = renderHook(() => useLabelTabsSection());
        expect(result.current.state.isUnavailable).toBe(false);

        act(() => {
          useDesignerStore.setState({
            params: {
              ...shortBin,
              extraWallHeightMm: 10,
              compartments: { ...shortBin.compartments, cols: 2, rows: 1, cells: [0, 1] },
            },
          });
        });
        rerender();
        expect(result.current.state.isUnavailable).toBe(true);
      });

      it('lifts a saved height into the collar when a deeper tab needs it', () => {
        setCollared({ height: nominalCeiling6u });
        const { result } = renderHook(() => useLabelTabsSection());

        act(() => {
          result.current.handlers.setTabDepth(37);
        });

        const { label } = useDesignerStore.getState().params;
        expect(label.height).toBe(38);
        expect(label.followsExtraWallHeight).toBe(true);
        expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
      });

      it('lifts a saved height into the collar when socket mode deepens the tab', () => {
        // 3u at 6.4mm: the nominal ceiling sits under the 14mm socket depth,
        // so only the collar leaves room for the lift.
        const heightUnitMm = 6.4;
        expect(
          3 * heightUnitMm - GRIDFINITY_SPEC.SOCKET_HEIGHT - GRIDFINITY_SPEC.LIP_SMALL_TAPER
        ).toBeLessThan(14);
        useDesignerStore.setState({
          params: {
            ...DEFAULT_BIN_PARAMS,
            heightUnitMm,
            extraWallHeightMm: 4,
            label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 12, height: 13 },
          },
        });
        const { result } = renderHook(() => useLabelTabsSection());

        act(() => {
          result.current.handlers.setTabMode('socket');
        });

        const { label } = useDesignerStore.getState().params;
        expect(label.depth).toBe(14);
        expect(label.height).toBe(15);
        expect(label.followsExtraWallHeight).toBe(true);
        expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
      });

      it('stops the stepper at the divider top on a bin with dividers', () => {
        setCollared({ followsExtraWallHeight: true });
        const { params } = useDesignerStore.getState();
        useDesignerStore.setState({
          params: {
            ...params,
            compartments: { ...params.compartments, cols: 2, rows: 1, cells: [0, 1] },
          },
        });
        const { result } = renderHook(() => useLabelTabsSection());
        expect(result.current.state.tabHeightMm).toBeCloseTo(nominalCeiling6u);
        expect(result.current.state.tabHeightMax).toBeCloseTo(nominalCeiling6u);
      });

      it('keeps a saved default where it was but lets the stepper climb into the collar', () => {
        setCollared({});
        const { result } = renderHook(() => useLabelTabsSection());
        expect(result.current.state.tabHeightMm).toBeCloseTo(nominalCeiling6u);
        expect(result.current.state.tabHeightMax).toBeCloseTo(collaredCeiling6u);

        act(() => {
          result.current.handlers.setTabHeight(nominalCeiling6u + 1);
        });

        const { label } = useDesignerStore.getState().params;
        expect(label.height).toBeCloseTo(nominalCeiling6u + 1);
        expect(label.followsExtraWallHeight).toBe(true);
        expect(result.current.state.tabHeightMm).toBeCloseTo(nominalCeiling6u + 1);
        expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
      });
    });

    it('setTabDepth leaves height untouched when height is unset (default-at-top)', () => {
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabDepth(18);
      });

      expect(useDesignerStore.getState().params.label.depth).toBe(18);
      // Optional field stays undefined — no migration of legacy designs.
      expect(useDesignerStore.getState().params.label.height).toBeUndefined();
    });
  });

  describe('edges + inset (#1898)', () => {
    it('setTabEdges writes the edge value', () => {
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabEdges('both');
      });

      expect(useDesignerStore.getState().params.label.edges).toBe('both');
    });

    it('setTabInset writes the inset value', () => {
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabInset(5);
      });

      expect(useDesignerStore.getState().params.label.inset).toBe(5);
    });

    it('tabDepthMax clamps against innerD - 1', () => {
      // 1u × 1u × 3u bin: innerD ≈ 38mm. Bridge guard caps depth at 37.
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1 },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      // Static max is 50, but dynamic should be smaller.
      expect(result.current.state.tabDepthMax).toBeLessThan(50);
    });

    it('tabInsetMax for back-only mode = cellD - depth', () => {
      // Default 2u × 2u × 3u bin has rows=1, so cellD = innerD ≈ 81mm.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 12, edges: 'back' },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabInsetMax).toBeGreaterThan(30);
    });

    it('tabInsetMax tightens in both mode = (cellD - 2·depth) / 2', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 12, edges: 'both' },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      // (cellD - 2·12) / 2 ≈ (81 - 24) / 2 ≈ 28.5
      expect(result.current.state.tabInsetMax).toBeGreaterThan(20);
      expect(result.current.state.tabInsetMax).toBeLessThan(40);
    });

    it('tabInsetMax uses cellD (not innerD) so multi-row bins get a conservative ceiling', () => {
      // Greptile review on: with 4 rows on a 2u-deep bin (innerD ≈ 81mm),
      // cellD ≈ 20mm. Back-only mode with depth=8 → cellD - depth = 12mm.
      // The pre-fix formula `innerD - depth` would have offered up to 73mm —
      // most of which the per-compartment collision check rejects.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            rows: 4,
            cells: [0, 1, 2, 3],
          },
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 8, edges: 'back' },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabInsetMax).toBeLessThan(15);
    });

    it('tabsWillSilentlyDrop fires when both tabs would overlap', () => {
      // 1×1×3u bin, edges='both', depth=18, inset=5 → 2·18 + 2·5 = 46 > innerD≈38.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'both', depth: 18, inset: 5 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);
    });

    it('tabsWillSilentlyDrop does not fire when there is room for both tabs', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'both', depth: 10, inset: 0 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('tabsWillSilentlyDrop also fires when single-edge depth+inset overflows compartment', () => {
      // 1×1×3u bin, edges='back', depth=30, inset=15 → 45 > innerD≈38.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'back', depth: 30, inset: 15 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);
    });

    it('tabsWillSilentlyDrop fires when bridge guard would drop tab', () => {
      // depth >= innerD pushes the tab body through the opposite wall.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'back', depth: 45, inset: 0 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);
    });

    it('tabsWillSilentlyDrop fires when depth reaches the relieved socket shelf', () => {
      // 3u lipped bin: interior ceiling 15.3mm, click-in socket default
      // shelf = 14.5mm. depth 15 fits under the ceiling but not under the
      // relieved shelf — the builder drops the tab, so the UI must warn.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, mode: 'socket', depth: 15 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);
    });

    it('tabsWillSilentlyDrop stays quiet for a socket depth under the relieved shelf', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, mode: 'socket', depth: 14 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('tabsWillSilentlyDrop fires for an explicit height inside the lip taper band', () => {
      // Explicit height 15.8mm sits between the interior ceiling (15.3) and
      // the raw wall top (16) — the builder rejects it, so the UI must warn
      // (it previously compared against the raw wall top and stayed silent).
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 10, height: 15.8 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);
    });

    it('blames the tab height, under Tab shape, for a shelf above the ceiling', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'back', depth: 10, height: 15.8 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      const { warnings } = result.current.state;
      expect(warnings.map((w) => [w.id, w.group])).toEqual([['tab-too-high', 'shape']]);
      expect(warnings[0].message).toBe(en['binDesigner.tabTooHighWarning']);
    });

    it('gives both warnings when the tabs are too deep and too high', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'both', depth: 14, inset: 8, height: 15.8 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.warnings.map((w) => w.id)).toEqual([
        'edges-collision',
        'tab-too-high',
      ]);
    });
  });

  describe('auto-fix', () => {
    it('clamps inset to 0 when both-mode collision fires', () => {
      // 2u bin, edges='both', depth=12, inset=30 → triggers collision.
      // Auto-fix priority: inset → depth → ... so dropping inset to 0
      // should be enough (2·12 + 0 = 24 < ~81 innerD).
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'both', depth: 12, inset: 30 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.inset).toBe(0);
      expect(after.edges).toBe('both');
      expect(after.depth).toBe(12);
    });

    it('clamps depth when bridge guard would fire', () => {
      // 1×1×3u bin, depth=45 ≥ innerD≈38 → bridge guard. Auto-fix
      // clamps depth down to fit (innerD - 1 ≈ 37, but limited by
      // tabDepthMax which floors innerD - 1).
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, edges: 'back', depth: 45, inset: 0 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.depth).toBeLessThan(45);
      expect(after.edges).toBe('back');
      expect(result.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('demotes edges=both → back when two tabs cannot fit but one can', () => {
      // 1×1 bin with 3 rows: cellD ≈ 13mm. Two 8mm-minimum tabs can't share
      // a 13mm compartment, but a single tab fits fine → demote to back and
      // land on a depth that actually generates.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            rows: 3,
            cells: [0, 1, 2],
          },
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            edges: 'both',
            depth: 12,
            inset: 0,
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.edges).toBe('back');
      expect(after.enabled).toBe(true);

      const { result: rerendered } = renderHook(() => useLabelTabsSection());
      expect(rerendered.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('clamps height back into range when it is too low for the current depth', () => {
      // 5u-tall bin → wallHeight ≈ 30mm, so depth=12 fits comfortably.
      // height=10 is invalid (height ≤ depth) → auto-fix lifts height to
      // depth+1.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          height: 5,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 12, height: 10 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.height).toBeGreaterThan(after.depth);
    });

    it('clamps depth down to fit the wall height ceiling when too deep', () => {
      // 3u-tall bin: wallHeight ≈ 16mm. depth=20 means tabHeight=depth=20 >
      // wallHeight → the global height guard fires and no geometry can be
      // produced. Auto-fix clamps depth to (height-1) when height is set,
      // or (wallHeight-1) when height is implicit.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 20, height: 15 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.enabled).toBe(true);
      expect(after.depth).toBeLessThan(after.height!);
      expect(after.depth).toBeLessThanOrEqual(14);
    });

    it('does not touch state when geometry already fits', () => {
      // Default config — should be a no-op.
      const before = useDesignerStore.getState().params.label;
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const after = useDesignerStore.getState().params.label;
      expect(after.depth).toBe(before.depth);
      expect(after.edges).toBe(before.edges ?? 'back');
      expect(after.inset).toBe(before.inset ?? 0);
    });
  });

  describe('socket mode (#2666)', () => {
    it('setTabMode(socket) lifts depth to the socket minimum', () => {
      // Default depth is 12 — below the 14mm socket floor.
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabMode('socket');
      });

      const { label } = useDesignerStore.getState().params;
      expect(label.mode).toBe('socket');
      expect(label.depth).toBe(14);
    });

    it('setTabMode(socket) keeps a depth already above the minimum', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, depth: 20 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setTabMode('socket');
      });

      expect(useDesignerStore.getState().params.label.depth).toBe(20);
    });

    it('reports the plate plan for the default 2×2 bin', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      // Default bin is 2×2 with a single compartment (~81.1mm inner) → 2U.
      expect(result.current.state.isSocketMode).toBe(true);
      expect(result.current.state.socketLock).toBeUndefined();
      expect(result.current.state.rowsForced).toBe(false);
      expect(result.current.state.plateWidthRows).toHaveLength(1);
      expect(result.current.state.plateWidthRows[0].autoWidthU).toBe(2);
    });

    it('lists row captions when no compartment is wide enough for a plate', () => {
      // Four columns across a 3-wide bin: each compartment is narrower than a 1U socket.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 3,
          depth: 2,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
          compartments: { cols: 4, rows: 2, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5, 6, 7] },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      expect(result.current.state.rowsForced).toBe(true);
      expect(result.current.state.spanning).toBe(true);
      expect(result.current.state.textRows.map((r) => r.index)).toEqual([0, 1]);
    });

    it('offers no caption field for a row whose shelf cannot fit', () => {
      // The shelf plus its inset is deeper than either row, so the worker
      // builds no tab there.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 2,
          depth: 1,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, span: true, depth: 14, inset: 8 },
          compartments: { cols: 1, rows: 2, thickness: 1.2, cells: [0, 1] },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      expect(result.current.state.spanning).toBe(true);
      expect(result.current.state.textRows).toEqual([]);
    });

    it('sizes plates against the overhang-widened interior the worker builds in', () => {
      // Nominally too narrow for a 1U socket; the overhang widens them past it.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 2,
          depth: 2,
          overhang: { left: 19, right: 19, front: 0, back: 0 },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
          compartments: { cols: 3, rows: 1, thickness: 1.2, cells: [0, 1, 2] },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      expect(result.current.state.rowsForced).toBe(false);
      expect(result.current.state.plateWidthRows.map((r) => r.autoWidthU)).toEqual([1, 1, 1]);
    });

    it('disables the socket segment when nothing fits', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 0.5 },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      expect(result.current.state.socketLock).toBe(en['binDesigner.tabMode.socketTooNarrow']);
    });

    it('raises the depth stepper floor in socket mode', () => {
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabDepthMin).toBe(8);

      act(() => {
        result.current.handlers.setTabMode('socket');
      });

      expect(result.current.state.tabDepthMin).toBe(14);
    });

    it('autoFix demotes socket mode to text when compartments are too shallow', () => {
      // Three stacked rows on a 1×1 bin: ~13mm-deep compartments fit a text
      // tab but not the 14mm socket depth floor — clamping depth alone is a
      // dead end, so the fix must fall back to text mode.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          height: 6,
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 14,
          },
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 1,
            rows: 3,
            cells: [0, 1, 2],
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const { label } = useDesignerStore.getState().params;
      expect(label.mode).toBe('text');
      expect(label.enabled).toBe(true);
      expect(label.depth).toBeLessThan(14);

      const { result: after } = renderHook(() => useLabelTabsSection());
      expect(after.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('autoFix repairs a socket design whose explicit height the relief now caps', () => {
      // The old stepper let a 3u lipped bin reach depth 15 / height 15.3 (its
      // ceiling was the pre-relief interior ceiling, and tabHeightMin collapsed
      // onto it). The shelf now caps at the relieved plane, so depth 15 leaves
      // no gusset and the builder drops every tab. Auto-fix has to pull the
      // design back under the capped plane, not switch the feature off.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 15,
            height: 15.3,
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const { label } = useDesignerStore.getState().params;
      expect(label.enabled).toBe(true);
      expect(label.mode).toBe('socket');
      expect(label.depth).toBe(14);
      expect(label.height).toBeCloseTo(RELIEVED_SHELF_3U);

      const { result: after } = renderHook(() => useLabelTabsSection());
      expect(after.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('autoFix keeps socket mode when only the inset is broken (fractional relieved shelf)', () => {
      // 3u lipped bin in click-in socket mode: the relieved default shelf still
      // accepts the 14mm socket depth floor (14 < relieved shelf). A huge inset
      // trips the silent-drop warning; auto-fix must zero the inset and KEEP
      // socket mode — a flat `floor(shelf − 1)` ceiling (13) wrongly made socket
      // mode look infeasible and demoted it to text (greptile review on the
      // stacking-relief PR).
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 14,
            inset: 70,
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());
      expect(result.current.state.tabsWillSilentlyDrop).toBe(true);

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      const { label } = useDesignerStore.getState().params;
      expect(label.mode).toBe('socket');
      expect(label.enabled).toBe(true);
      expect(label.depth).toBe(14);
      expect(label.inset).toBe(0);

      const { result: after } = renderHook(() => useLabelTabsSection());
      expect(after.current.state.tabsWillSilentlyDrop).toBe(false);
    });

    it('autoFix disables the feature when no mode fits the compartments', () => {
      // Five stacked rows: ~7.8mm compartments are below even the 8mm text
      // depth floor — nothing fits, so the fix disables the feature instead
      // of clamping to an infeasible depth.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 1,
          depth: 1,
          height: 6,
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 14,
          },
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 1,
            rows: 5,
            cells: [0, 1, 2, 3, 4],
          },
        },
      });
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.autoFixDimensions();
      });

      expect(useDesignerStore.getState().params.label.enabled).toBe(false);
    });

    it('setPlateFitOffset stores the offset on the label config', () => {
      const { result } = renderHook(() => useLabelTabsSection());

      act(() => {
        result.current.handlers.setPlateFitOffset(0.1);
      });

      expect(useDesignerStore.getState().params.label.plateFitOffset).toBe(0.1);
    });
  });

  describe('overflow report scoping', () => {
    const withOverflow = (overflow: LabelTextOverflow[], span = false) => {
      useDesignerStore.setState((prev) => ({
        params: {
          ...prev.params,
          label: { ...prev.params.label, enabled: true, span },
          compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1] },
        },
        generation: {
          ...prev.generation,
          status: 'complete',
          builtEpoch: prev.generation.epoch,
          mesh: { ...(prev.generation.mesh ?? {}), labelTextOverflow: overflow },
        },
      }));
      return renderHook(() => useLabelTabsSection());
    };

    it('applies a compartment-scoped report in per-compartment mode', () => {
      const { result } = withOverflow([{ scope: 'compartment', index: 1 }]);
      expect(result.current.state.textRows.map((r) => r.overflows)).toEqual([false, true]);
    });

    it('ignores a row-scoped report in per-compartment mode', () => {
      // Index alone is ambiguous — the report is compartment-indexed by default
      // and row-indexed under `span`, so row 1 must not light up compartment 1.
      const { result } = withOverflow([{ scope: 'row', index: 1 }]);
      expect(result.current.state.textRows.every((r) => !r.overflows)).toBe(true);
    });

    it('offers the one depth that the build names for every short tab', () => {
      const { result } = withOverflow([
        { scope: 'compartment', index: 0, tooShort: true, fitsAtDepthMm: 13 },
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 13 },
      ]);
      expect(result.current.state.deeperTabsMm).toBe(13);
      expect(result.current.state.textRows.map((r) => r.fitsDeeper)).toEqual([true, true]);
      act(() => result.current.handlers.deepenTabs());
      expect(useDesignerStore.getState().params.label.depth).toBe(13);
    });

    it('writes no depth while a build runs, because the report belongs to the last build', () => {
      useDesignerStore.setState((prev) => ({
        params: { ...prev.params, label: { ...prev.params.label, depth: 8 } },
      }));
      const { result } = withOverflow([
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 12 },
      ]);
      act(() => useDesignerStore.getState().setGenerationStatus('generating'));
      expect(result.current.state.reportStale).toBe(true);
      expect(result.current.state.deeperTabsMm).toBe(12);
      act(() => result.current.handlers.deepenTabs());
      expect(useDesignerStore.getState().params.label.depth).toBe(8);
      act(() => useDesignerStore.getState().setGenerationStatus('complete'));
      act(() => result.current.handlers.deepenTabs());
      expect(useDesignerStore.getState().params.label.depth).toBe(12);
    });

    it('writes no depth after an edit that has not built yet, though the last build completed', () => {
      useDesignerStore.setState((prev) => ({
        params: { ...prev.params, label: { ...prev.params.label, depth: 8 } },
      }));
      const { result } = withOverflow([
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 12 },
      ]);
      const built = useDesignerStore.getState().generation.epoch;
      act(() =>
        useDesignerStore.setState((prev) => ({
          generation: { ...prev.generation, epoch: built + 1 },
        }))
      );
      expect(useDesignerStore.getState().generation.status).toBe('complete');
      expect(result.current.state.reportStale).toBe(true);
      act(() => result.current.handlers.deepenTabs());
      expect(useDesignerStore.getState().params.label.depth).toBe(8);
      act(() => useDesignerStore.getState().setBuiltEpoch(built + 1));
      act(() => result.current.handlers.deepenTabs());
      expect(useDesignerStore.getState().params.label.depth).toBe(12);
    });

    it('lifts a set shelf height with the depth no higher than the planner keeps a tab', () => {
      useDesignerStore.setState((prev) => ({
        params: {
          ...prev.params,
          height: 3,
          label: { ...prev.params.label, depth: 8, height: 8 },
        },
      }));
      const { result } = withOverflow([
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 15 },
      ]);
      act(() => result.current.handlers.deepenTabs());
      const params = useDesignerStore.getState().params;
      expect(params.label.depth).toBe(15);
      // A 3u lipped bin has 15.55 mm inside, below the 16 mm a plain lift asks for.
      expect(params.label.height ?? Infinity).toBeLessThan(16);
      const dims = labelTabInteriorDims(params);
      expect(dims).not.toBeNull();
      if (dims === null) return;
      expect(
        planLabelTabLayout(
          params,
          dims.innerW,
          dims.innerD,
          dims.interiorHeight,
          params.wallThickness
        )
      ).not.toBeNull();
    });

    it('never offers a depth the tabs already reach, from a report of an older build', () => {
      useDesignerStore.setState((prev) => ({
        params: { ...prev.params, label: { ...prev.params.label, depth: 14 } },
      }));
      const { result } = withOverflow([
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 12 },
      ]);
      expect(result.current.state.deeperTabsMm).toBeUndefined();
    });

    it('offers no depth past the stepper', () => {
      const { result } = withOverflow([
        { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 500 },
      ]);
      expect(result.current.state.deeperTabsMm).toBeUndefined();
      expect(result.current.state.textRows[1]).toMatchObject({ tooShort: true });
      expect(result.current.state.textRows[1]?.fitsDeeper).toBeUndefined();
    });
  });

  describe('layoutLabelFillsBlank', () => {
    const DESIGN = 'design-1';

    function render(
      compartments: Partial<typeof DEFAULT_BIN_PARAMS.compartments> = {},
      linkedDesignId: string = DESIGN
    ) {
      useDesignerStore.setState({
        currentDesignId: DESIGN,
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
        },
      });
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: [createTestBin({ linkedDesignId: designId(linkedDesignId), label: 'Screws' })],
        }),
      });
      return renderHook(() => useLabelTabsSection()).result.current.state.layoutLabelFillsBlank;
    }

    afterEach(() => {
      resetAllStores();
    });

    it('is set for a blank single caption of a design the layout links', () => {
      expect(render()).toBe(true);
    });

    it('is clear when no layout bin links the design', () => {
      expect(render({}, 'another-design')).toBe(false);
    });

    it('is clear when the design has its own caption', () => {
      expect(render({ compartmentTexts: ['NUTS'] })).toBe(false);
    });

    it('is clear for a design with several compartments', () => {
      expect(render({ cols: 2, cells: [0, 1] })).toBe(false);
    });
  });
});
