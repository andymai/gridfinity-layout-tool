import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { WallSurfaceSection } from './WallSurfaceSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import type { WallPatternSides } from '@/features/bin-designer/types';
import en from '@/i18n/locales/en';

/** A FeatureToggle's block: the switch row plus the reason text under it. */
function toggleBlock(name: string): HTMLElement {
  const block = screen.getByRole('switch', { name }).parentElement?.parentElement;
  if (!block) throw new Error(`no toggle block for ${name}`);
  return block;
}

describe('WallSurfaceSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders pattern selector with all options', () => {
    render(<WallSurfaceSection />);
    expect(screen.getByText('Wall pattern')).toBeInTheDocument();
    expect(screen.getByText('Solid')).toBeInTheDocument();
    expect(screen.getByText('Honeycomb')).toBeInTheDocument();
  });

  it('offers a way to the height when the pattern stops below the extra wall height', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        extraWallHeightMm: 14,
        wallPattern: { enabled: true, pattern: 'honeycomb' as const },
      },
    });
    render(<WallSurfaceSection />);
    expect(
      screen.getByText('The pattern stops below the 14 mm of extra wall height')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit height' })).toBeInTheDocument();
  });

  it('shows partial slot note when some walls slotted and pattern enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        wallPattern: { enabled: true, pattern: 'honeycomb' as const },
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: false, pitch: 20 },
        },
      },
    });

    render(<WallSurfaceSection />);
    expect(screen.getByText('Walls with divider slots will keep solid walls')).toBeInTheDocument();
  });

  describe('strut width', () => {
    it('offers a strut width slider for a stamped pattern', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, wallPattern: { enabled: true, pattern: 'honeycomb' } },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByText('Strut width')).toBeInTheDocument();
    });

    it('hides it for a kumiko lattice, which has its own strut model', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, wallPattern: { enabled: true, pattern: 'goma' } },
      });
      render(<WallSurfaceSection />);
      expect(screen.queryByText('Strut width')).not.toBeInTheDocument();
    });
  });

  describe('wall text (#2695)', () => {
    it('hides the inputs until the toggle is switched on', () => {
      render(<WallSurfaceSection />);
      expect(screen.getByText('Wall text')).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Front wall text' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
      for (const side of ['Front', 'Back', 'Left', 'Right']) {
        expect(screen.getByRole('textbox', { name: `${side} wall text` })).toBeInTheDocument();
      }
    });

    it('opens expanded when the design already has wall text', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByRole('textbox', { name: 'Front wall text' })).toBeInTheDocument();
    });

    it('commits a wall string on blur', () => {
      render(<WallSurfaceSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
      const input = screen.getByRole('textbox', { name: 'Front wall text' });
      fireEvent.change(input, { target: { value: 'Cables' } });
      fireEvent.blur(input);
      expect(useDesignerStore.getState().params.surfaceText?.walls?.front).toBe('Cables');
    });

    it('collapses an opened-but-empty toggle when the active design switches', () => {
      render(<WallSurfaceSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
      expect(screen.getByRole('textbox', { name: 'Front wall text' })).toBeInTheDocument();

      act(() => {
        useDesignerStore.setState({ currentDesignId: 'another-design' });
      });
      expect(screen.queryByRole('textbox', { name: 'Front wall text' })).not.toBeInTheDocument();
    });

    it('clears all wall text and collapses when toggled off', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          surfaceText: {
            walls: { front: 'Cables', left: 'USB' },
            wallStyles: { front: { mode: 'emboss' } },
          },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      // Auto-opened because text exists; toggling off clears every wall.
      fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
      expect(useDesignerStore.getState().params.surfaceText?.walls).toBeUndefined();
      expect(useDesignerStore.getState().params.surfaceText?.wallStyles).toBeUndefined();
      expect(screen.queryByRole('textbox', { name: 'Front wall text' })).not.toBeInTheDocument();
    });

    it('shows mode + anchor pickers only when text is present', () => {
      const { unmount } = render(<WallSurfaceSection />);
      expect(screen.queryByRole('radio', { name: 'Emboss' })).not.toBeInTheDocument();
      unmount();

      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByRole('radio', { name: 'Emboss' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Top left' })).toBeInTheDocument();
    });

    it('anchor picker writes the anchor onto the wall style', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      // Not 'Bottom left': the default preset already anchors there, so the
      // setter's no-op guard would (correctly) swallow it and the test would
      // pass without the picker being wired to anything.
      fireEvent.click(screen.getByRole('radio', { name: 'Top right' }));
      expect(useDesignerStore.getState().params.surfaceText?.allWallsStyle?.anchor).toBe(
        'top-right'
      );
    });

    it('mode picker writes the wall style', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      fireEvent.click(screen.getByRole('radio', { name: 'Emboss' }));
      expect(useDesignerStore.getState().params.surfaceText?.allWallsStyle?.mode).toBe('emboss');
    });

    it('replaces the inputs with a reason for polygon bins', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      expect(screen.queryByRole('textbox', { name: 'Front wall text' })).not.toBeInTheDocument();
      expect(toggleBlock('Wall text')).toHaveTextContent('Not available for custom-shape bins.');
    });

    // A solid body has the same outer wall a hollow one does; only the interior
    // features it disables are unavailable.
    it('keeps the inputs on a solid bin', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          style: 'solid',
          base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
          surfaceText: { walls: { front: 'BITS' } },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByRole('textbox', { name: 'Front wall text' })).toHaveValue('BITS');
      expect(screen.queryByText('Not available for solid bins.')).not.toBeInTheDocument();
    });

    it('flips one wall to its inside face and shows a separate inside anchor', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          surfaceText: { walls: { front: 'Cables', back: 'Spoons' } },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      expect(screen.queryByRole('radiogroup', { name: 'Inside wall text position' })).toBeNull();

      const backFace = screen.getByRole('radiogroup', { name: 'Back wall text face' });
      fireEvent.click(within(backFace).getByRole('radio', { name: 'Inside' }));
      expect(useDesignerStore.getState().params.surfaceText?.wallFaces).toEqual({ back: 'inside' });

      const inside = screen.getByRole('radiogroup', { name: 'Inside wall text position' });
      fireEvent.click(within(inside).getByRole('radio', { name: 'Center' }));
      const st = useDesignerStore.getState().params.surfaceText;
      expect(st?.insideStyle?.anchor).toBe('center');
      expect(st?.style?.anchor).toBeUndefined();
    });

    it('disables the inside face on a solid bin', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          style: 'solid',
          base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
          surfaceText: { walls: { front: 'BITS' } },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      const frontFace = screen.getByRole('radiogroup', { name: 'Front wall text face' });
      expect(within(frontFace).getByRole('radio', { name: 'Inside' })).toBeDisabled();
      expect(screen.getAllByText('A solid bin has no inside face.')).toHaveLength(1);
    });

    it('keeps a scooped inside wall reachable from the keyboard to move it back outside', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true, side: 'front' },
          surfaceText: { walls: { front: 'BITS' }, wallFaces: { front: 'inside' } },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      const face = screen.getByRole('radiogroup', { name: 'Front wall text face' });
      const inside = within(face).getByRole('radio', { name: 'Inside' });
      expect(inside).toHaveAttribute('aria-checked', 'true');
      expect(inside).toBeDisabled();
      expect(within(face).getByRole('radio', { name: 'Outside' })).toHaveAttribute('tabindex', '0');
    });

    it('disables the inside face only on a scooped wall', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true, side: 'front' },
          surfaceText: { walls: { front: 'BITS' } },
        },
        ui: { ...DEFAULT_UI_STATE },
      });
      render(<WallSurfaceSection />);
      const inside = (wall: string): HTMLElement =>
        within(screen.getByRole('radiogroup', { name: `${wall} wall text face` })).getByRole(
          'radio',
          { name: 'Inside' }
        );
      expect(inside('Front')).toBeDisabled();
      expect(inside('Back')).toBeEnabled();
      // Said inline: a disabled segment takes no pointer, so a hover title would never show.
      expect(screen.getAllByText("The finger scoop covers this wall's inside face.")).toHaveLength(
        1
      );
    });
  });

  describe('patterned walls (#2966)', () => {
    const patterned = (sides?: WallPatternSides) => ({
      ...DEFAULT_BIN_PARAMS,
      wallPattern: {
        ...DEFAULT_BIN_PARAMS.wallPattern,
        enabled: true,
        ...(sides ? { sides } : {}),
      },
    });

    it('hides the side selector until a pattern is picked', () => {
      render(<WallSurfaceSection />);
      expect(screen.queryByRole('switch', { name: 'Front' })).not.toBeInTheDocument();
    });

    it('shows all four walls selected for a freshly enabled pattern', () => {
      useDesignerStore.setState({ params: patterned() });
      render(<WallSurfaceSection />);
      expect(screen.getByText('Patterned walls')).toBeInTheDocument();
      for (const side of ['Left', 'Right', 'Front', 'Back']) {
        expect(screen.getByRole('switch', { name: side })).toHaveAttribute('aria-checked', 'true');
      }
    });

    it('writes the full side record when a wall is toggled off', () => {
      useDesignerStore.setState({ params: patterned() });
      render(<WallSurfaceSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'Back' }));
      expect(useDesignerStore.getState().params.wallPattern.sides).toEqual({
        left: true,
        right: true,
        front: true,
        back: false,
      });
    });

    it('explains an all-deselected pattern instead of silently doing nothing', () => {
      // Compartments present, so the divider checkbox IS available — only then
      // is pointing the user at it actionable.
      useDesignerStore.setState({
        params: {
          ...patterned({ left: false, right: false, front: false, back: false }),
          compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 },
        },
      });
      render(<WallSurfaceSection />);
      expect(
        screen.getByText('Pick a wall, or pattern the divider walls below')
      ).toBeInTheDocument();
    });

    it('reads an all-deselected pattern with dividers on as dividers-only', () => {
      useDesignerStore.setState({
        params: {
          ...patterned({ left: false, right: false, front: false, back: false }),
          compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 },
          wallPattern: {
            ...DEFAULT_BIN_PARAMS.wallPattern,
            enabled: true,
            dividers: true,
            sides: { left: false, right: false, front: false, back: false },
          },
        },
      });
      render(<WallSurfaceSection />);
      expect(
        screen.getByText('Outer walls stay solid: only the dividers are patterned')
      ).toBeInTheDocument();
    });

    it('does not point at the divider checkbox when it is disabled', () => {
      // A 1×1 compartment bin has no dividers to pattern, so "or pattern the
      // divider walls below" would send the user to a control they can't enable.
      useDesignerStore.setState({
        params: patterned({ left: false, right: false, front: false, back: false }),
      });
      render(<WallSurfaceSection />);
      expect(screen.getByText('Nothing is patterned: pick at least one wall')).toBeInTheDocument();
      expect(
        screen.queryByText('Pick a wall, or pattern the divider walls below')
      ).not.toBeInTheDocument();
    });

    it('replaces the selector with a reason when kumiko cannot render on this bin', () => {
      // Custom shape: buildKumikoWallPatterns bails on a polygon footprint, so
      // every wall exports solid — the chips must not claim otherwise.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
          wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'mitsukude' },
        },
      });
      const { unmount } = render(<WallSurfaceSection />);
      expect(screen.queryByRole('switch', { name: 'Front' })).not.toBeInTheDocument();
      expect(
        screen.getByText('Kumiko patterns need a rectangular bin, so these walls stay solid')
      ).toBeInTheDocument();
      unmount();

      // Slotted on one axis: the wrap needs all four walls slot-free.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          style: 'slotted',
          slotConfig: {
            ...DEFAULT_BIN_PARAMS.slotConfig,
            x: { enabled: true, pitch: 20 },
            y: { enabled: false, pitch: 20 },
          },
          wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'mitsukude' },
        },
      });
      render(<WallSurfaceSection />);
      expect(screen.queryByRole('switch', { name: 'Front' })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          'Kumiko patterns need all four walls free of divider slots, so these walls stay solid'
        )
      ).toBeInTheDocument();
    });

    it('keeps the selector for a kumiko pattern on a plain rectangular bin', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'mitsukude' },
        },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByRole('switch', { name: 'Front' })).toBeInTheDocument();
    });

    it('disables a slot-blocked wall and explains why', () => {
      useDesignerStore.setState({
        params: {
          ...patterned(),
          style: 'slotted',
          slotConfig: {
            ...DEFAULT_BIN_PARAMS.slotConfig,
            x: { enabled: true, pitch: 20 },
            y: { enabled: false, pitch: 20 },
          },
        },
      });
      render(<WallSurfaceSection />);
      const left = screen.getByRole('switch', { name: 'Left' });
      expect(left).toBeDisabled();
      // Disabled reads as off even though the stored selection is untouched.
      expect(left).toHaveAttribute('aria-checked', 'false');
      expect(left).toHaveAttribute('title', 'This wall has divider slots and stays solid');
      expect(screen.getByRole('switch', { name: 'Front' })).toBeEnabled();
    });
  });

  it('renders with honeycomb pattern selected', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        wallPattern: { enabled: true, pattern: 'honeycomb' as const },
      },
    });

    render(<WallSurfaceSection />);
    const select = screen.getByRole<HTMLSelectElement>('combobox');
    expect(select.value).toBe('honeycomb');
  });

  describe('label slots', () => {
    const on = {
      enabled: true,
      sides: { front: true, back: false, left: false, right: false },
      everyCells: 1,
    };

    it('hides the controls until the toggle is switched on', () => {
      render(<WallSurfaceSection />);
      expect(
        screen.queryByRole('group', { name: 'Walls with label slots' })
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('switch', { name: 'Label slots' }));
      expect(screen.getByRole('group', { name: 'Walls with label slots' })).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Front' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('switch', { name: 'Back' })).toHaveAttribute('aria-checked', 'false');
      expect(useDesignerStore.getState().params.wallLabelSlots?.enabled).toBe(true);
    });

    it('opens expanded and reports the plate count for a saved config', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, wallLabelSlots: on },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByText('3 slots for 1u label plates')).toBeInTheDocument();
      expect(screen.getByText('Every cell')).toBeInTheDocument();
    });

    it('steps the pitch and shows it in words', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 4, wallLabelSlots: on },
      });
      render(<WallSurfaceSection />);
      fireEvent.click(screen.getByLabelText('Increase Slot spacing'));
      expect(useDesignerStore.getState().params.wallLabelSlots?.everyCells).toBe(2);
      expect(screen.getByText('Every 2 cells')).toBeInTheDocument();
      expect(screen.getByText('2 slots for 1u label plates')).toBeInTheDocument();
    });

    it('disables the toggle on a custom shape and says why', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } },
      });
      render(<WallSurfaceSection />);
      expect(screen.getByRole('switch', { name: 'Label slots' })).toBeDisabled();
      expect(toggleBlock('Label slots')).toHaveTextContent('Not available for custom-shape bins.');
    });

    it('greys out a wall whose cells are too narrow', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, gridUnitMm: 30, gridUnitMmY: 42, wallLabelSlots: on },
      });
      render(<WallSurfaceSection />);
      const front = screen.getByRole('switch', { name: 'Front' });
      expect(front).toBeDisabled();
      expect(front).toHaveAttribute('title', 'These cells are too narrow for a 1u plate');
      expect(screen.getByRole('switch', { name: 'Left' })).toBeEnabled();
      expect(
        screen.getByText('Nothing is cut: pick a wall whose cells can hold a plate')
      ).toBeInTheDocument();
    });
  });

  it('plays a clip of the wall pattern from the dot beside its picker', () => {
    render(<WallSurfaceSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Wall pattern' }));
    expect(screen.getByText(en['binDesigner.featureTip.wallPattern'])).toBeInTheDocument();
  });

  it('plays a clip of wall text, with its placement note in the same card', () => {
    render(<WallSurfaceSection />);
    expect(screen.queryByText(en['binDesigner.walls.text.hint'])).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Wall text' }));
    expect(screen.getByText(en['binDesigner.featureTip.wallText'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.walls.text.hint'])).toBeInTheDocument();
  });
});
