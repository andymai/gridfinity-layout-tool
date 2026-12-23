import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { OverhangSection } from './OverhangSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import en from '@/i18n/locales/en';
import { useLayoutStore } from '@/core/store/layout';
import { createDefaultLayout } from '@/core/constants';
import { createTestBin } from '@/test/testUtils';
import { binId, designId, gridUnits, mm } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import { taperWallHeightMm } from '@/shared/utils/wallDraft';

describe('OverhangSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders the four per-side controls', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 0, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    render(<OverhangSection />);
    expect(screen.getByText('Overhang')).toBeDefined();
    expect(screen.getByText('Left')).toBeDefined();
    expect(screen.getByText('Right')).toBeDefined();
    expect(screen.getByText('Front')).toBeDefined();
    expect(screen.getByText('Back')).toBeDefined();
  });

  it('treats a legacy non-zero overhang as enabled and reveals the controls', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, overhang: { left: 3, right: 0, front: 0, back: 2 } },
    });
    render(<OverhangSection />);
    expect(screen.getByText('Left')).toBeDefined();
    expect(screen.getByText('Back')).toBeDefined();
  });

  it('sets and clears the hovered side on pointer enter/leave', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 0, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    render(<OverhangSection />);
    // React derives onMouseEnter/Leave from delegated mouseover/mouseout.
    const left = screen.getByText('Left');
    fireEvent.mouseOver(left);
    expect(useDesignerStore.getState().ui.hoveredOverhangSide).toBe('left');
    fireEvent.mouseOut(left);
    expect(useDesignerStore.getState().ui.hoveredOverhangSide).toBeNull();
  });

  it('does not target the feet region when there is no overhang', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 0, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    render(<OverhangSection />);
    fireEvent.mouseOver(screen.getByText('Feet under overhang'));
    // Feet toggle is disabled without overhang → hover stays null.
    expect(useDesignerStore.getState().ui.hoveredOverhangSide).toBeNull();
  });

  it('targets the feet region when an overhang exists', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, overhang: { left: 0, right: 4, front: 0, back: 0 } },
    });
    render(<OverhangSection />);
    fireEvent.mouseOver(screen.getByText('Feet under overhang'));
    expect(useDesignerStore.getState().ui.hoveredOverhangSide).toBe('feet');
  });

  it('enabling the taper seeds per-side values from the overhang and clears feet', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, overhang: { left: 0, right: 8, front: 0, back: 0 } },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    const overhang = useDesignerStore.getState().params.overhang;
    expect(overhang?.taper?.enabled).toBe(true);
    expect(overhang?.taper?.right).toBe(8); // seeded to taper back to nominal
    expect(overhang?.feet).toBe(false); // mutually exclusive with feet
  });

  it('reveals the profile and taper-height controls when the taper is on', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 8,
          front: 0,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 5,
            left: 0,
            right: 8,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    expect(screen.getByRole('radio', { name: 'Chamfer' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Fillet' })).toBeDefined();
    expect(screen.getByText('Rises up')).toBeDefined();
  });

  it('separates the flare sides under their own heading and splits base from flare', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 20,
          front: 0,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 5,
            left: 0,
            right: 8,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    expect(screen.getByText('Flare, per side')).toBeDefined();
    // Stored 20mm at the rim is presented as 12mm of base plus 8mm of flare.
    expect(screen.getByRole('button', { name: /^Right/ }).textContent).toBe('12');
    expect(screen.getByRole('button', { name: /Flare Right/ }).textContent).toBe('8');
    // Distinct from the overhang control of the same visible name above it.
    expect(screen.getByRole('slider', { name: 'Right' })).toBeDefined();
    expect(screen.getByRole('slider', { name: 'Flare Right' })).toBeDefined();
  });

  it('adds flare on top of the base rather than eating into it (#2933)', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 19.5,
          front: 0,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 40,
            left: 0,
            right: 0,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    fireEvent.change(screen.getByRole('slider', { name: 'Flare Right' }), {
      target: { value: '20' },
    });
    const stored = useDesignerStore.getState().params.overhang;
    // Rim grows to base + flare; the base the user set is untouched.
    expect(stored?.right).toBe(39.5);
    expect(stored?.taper?.right).toBe(20);
  });

  it('allows flare on a side with no base overhang', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 0, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    expect(useDesignerStore.getState().params.overhang?.taper?.enabled).toBe(true);

    fireEvent.change(screen.getByRole('slider', { name: 'Flare Back' }), {
      target: { value: '15' },
    });
    const stored = useDesignerStore.getState().params.overhang;
    // Base stays at nominal, so the taper never cuts below the footprint.
    expect(stored?.back).toBe(15);
    expect(stored?.taper?.back).toBe(15);
  });

  it('leans a side by degrees with the Draft profile, over the base it keeps', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 1.5,
          front: 0,
          back: 0,
          enabled: true,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 10,
            left: 0,
            right: 0,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Draft' }));
    expect(screen.queryByText('Rises up')).toBeNull();
    expect(screen.getByText('Lean, per side')).toBeDefined();

    fireEvent.change(screen.getByRole('slider', { name: 'Lean Right in degrees' }), {
      target: { value: '2' },
    });
    const params = useDesignerStore.getState().params;
    const flare = Math.round(taperWallHeightMm(params) * Math.tan((2 * Math.PI) / 180) * 100) / 100;
    expect(params.overhang?.taper?.angleDeg?.right).toBe(2);
    expect(params.overhang?.taper?.right).toBe(flare);
    expect(params.overhang?.right).toBeCloseTo(1.5 + flare, 9);

    useDesignerStore.getState().setParam('height', DEFAULT_BIN_PARAMS.height + 6);
    const taller = useDesignerStore.getState().params;
    expect(taller.overhang?.taper?.angleDeg?.right).toBe(2);
    expect((taller.overhang?.taper?.right ?? 0) / taperWallHeightMm(taller)).toBeCloseTo(
      Math.tan((2 * Math.PI) / 180),
      3
    );
  });

  it('keeps a draft lean when Taper walls goes off and on again', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 1.5,
          front: 0,
          back: 0,
          enabled: true,
          taper: {
            enabled: true,
            profile: 'draft',
            bandHeight: 0,
            left: 0,
            right: 0,
            front: 0,
            back: 0,
            angleDeg: { left: 0, right: 0, front: 0, back: 0 },
          },
        },
      },
    });
    render(<OverhangSection />);
    fireEvent.change(screen.getByRole('slider', { name: 'Lean Right in degrees' }), {
      target: { value: '2' },
    });
    const leaned = useDesignerStore.getState().params.overhang;
    expect(leaned?.taper?.right).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Taper walls'));
    expect(useDesignerStore.getState().params.overhang?.right).toBe(1.5);
    fireEvent.click(screen.getByText('Taper walls'));
    const back = useDesignerStore.getState().params.overhang;
    expect(back?.taper?.angleDeg?.right).toBe(2);
    expect(back?.taper?.right).toBe(leaned?.taper?.right);
    expect(back?.right).toBe(leaned?.right);
  });

  it('says how far a side can lean when the flare cap holds a steep draft', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        height: 20,
        overhang: {
          left: 0,
          right: 0,
          front: 0,
          back: 0,
          enabled: true,
          taper: {
            enabled: true,
            profile: 'draft',
            bandHeight: 0,
            left: 0,
            right: 0,
            front: 0,
            back: 0,
            angleDeg: { left: 0, right: 45, front: 0, back: 0 },
          },
        },
      },
    });
    render(<OverhangSection />);
    expect(screen.getByText(/At this wall height, a side leans at most/)).toBeDefined();
  });

  it('holds the base steady when the taper is toggled off', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: {
          left: 0,
          right: 39.5,
          front: 0,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 40,
            left: 0,
            right: 20,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    const stored = useDesignerStore.getState().params.overhang;
    // Disabling sheds the flare instead of leaving a straight 39.5mm wall.
    expect(stored?.right).toBe(19.5);
    expect(stored?.taper?.enabled).toBe(false);
    // The dormant flare survives for re-enabling.
    expect(stored?.taper?.right).toBe(20);
  });

  it('leaves feet togglable once on, even with no base overhang left', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        // All rim, no base: feet have nothing to stand on, but they are already
        // enabled and must not become un-uncheckable.
        overhang: {
          left: 0,
          right: 8,
          front: 0,
          back: 0,
          feet: true,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 10,
            left: 0,
            right: 8,
            front: 0,
            back: 0,
          },
        },
      },
    });
    render(<OverhangSection />);
    const feet = screen.getByRole('switch', { name: 'Feet under overhang' });
    expect(feet.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(feet);
    expect(useDesignerStore.getState().params.overhang?.feet).toBe(false);
  });

  it('keeps feet on when the taper is enabled (they compose)', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 0, right: 8, front: 0, back: 0, feet: true },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    const stored = useDesignerStore.getState().params.overhang;
    expect(stored?.taper?.enabled).toBe(true);
    // Feet are framed from the base overhang, which the flare only widens above.
    expect(stored?.feet).toBe(true);
  });

  it('offers the taper on solid (cutout) bins (#3033)', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        overhang: { left: 8, right: 0, front: 0, back: 0 },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    expect(useDesignerStore.getState().params.overhang?.taper?.enabled).toBe(true);
  });

  it('allows the taper on multi-compartment bins (#3017)', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
        overhang: { left: 8, right: 0, front: 0, back: 0 },
      },
    });
    render(<OverhangSection />);
    fireEvent.click(screen.getByText('Taper walls'));
    expect(useDesignerStore.getState().params.overhang?.taper?.enabled).toBe(true);
  });

  it("shows the layout bin's overhang without writing it into the design", () => {
    const base = createDefaultLayout();
    useLayoutStore.setState({
      layout: {
        ...base,
        drawer: { ...base.drawer, width: gridUnits(5), depth: gridUnits(4) },
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: mm(6),
          magnetDepth: mm(2),
          paddingLeft: mm(4.5),
          paddingRight: mm(0),
          paddingFront: mm(0),
          paddingBack: mm(0),
        },
        bins: [
          createTestBin({
            id: binId('bin-1'),
            linkedDesignId: designId('design-1'),
            extendToMargin: true,
          }),
        ],
      },
    });
    useDesignerStore.setState({
      currentDesignId: 'design-1',
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 2, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    window.history.replaceState(null, '', '/designer?id=design-1&bin=bin-1');
    try {
      render(<OverhangSection />);
      expect(screen.getByText('Overhang from the layout')).toBeDefined();
      expect(screen.getByText('4.5 mm')).toBeDefined();
      expect(useDesignerStore.getState().params.overhang?.left).toBe(2);

      // The design's own Overhang still edits, for the placements that use it.
      fireEvent.click(screen.getByRole('switch', { name: 'Overhang' }));
      expect(useDesignerStore.getState().params.overhang?.enabled).toBe(false);
      expect(screen.getByText('Overhang from the layout')).toBeDefined();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  describe('on a custom shape', () => {
    // 2×2 with one half-cell off.
    const mask: CellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0] as (0 | 1)[],
    };
    const open = (overhang: BinParams['overhang']): void => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, cellMask: mask, overhang },
      });
      render(<OverhangSection />);
    };

    it('turns on, without feet or a taper', () => {
      open(undefined);
      fireEvent.click(screen.getByRole('switch', { name: 'Overhang' }));
      expect(useDesignerStore.getState().params.overhang).toMatchObject({
        enabled: true,
        customShape: true,
      });
      expect(screen.getByRole('switch', { name: 'Feet under overhang' })).toBeDisabled();
      expect(screen.getByRole('switch', { name: 'Taper walls' })).toBeDisabled();
    });

    it('reads as off for an older design that holds an unprinted overhang', () => {
      open({ enabled: true, left: 5, right: 0, front: 0, back: 0 });
      const toggle = screen.getByRole('switch', { name: 'Overhang' });
      expect(toggle).not.toBeChecked();
      fireEvent.click(toggle);
      expect(useDesignerStore.getState().params.overhang).toMatchObject({
        enabled: true,
        left: 5,
        customShape: true,
      });
    });
  });

  it('plays a clip of the feature from the dot beside its toggle', () => {
    render(<OverhangSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Overhang' }));
    expect(screen.getByText(en['binDesigner.featureTip.overhang'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.overhang.hint'])).toBeInTheDocument();
  });
});
