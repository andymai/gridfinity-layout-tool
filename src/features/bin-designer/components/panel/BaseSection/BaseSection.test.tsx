import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BaseSection } from './BaseSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import en from '@/i18n/locales/en';

describe('BaseSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('heads each family of controls', () => {
    render(<BaseSection />);

    expect(screen.getByText('Body type')).toBeInTheDocument();
    expect(screen.getByText('Mounting')).toBeInTheDocument();
    expect(screen.getByText('Feet')).toBeInTheDocument();
    expect(screen.getByText('Floor')).toBeInTheDocument();
  });

  it('notes a low-profile base it does not let the user change', () => {
    const note = /This layout uses a low-profile base/;
    render(<BaseSection />);
    expect(screen.queryByText(note)).not.toBeInTheDocument();

    act(() => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, lowProfile: true } },
      });
    });
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('renders the base controls under them', () => {
    render(<BaseSection />);

    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(screen.getByText('Screw holes')).toBeInTheDocument();
    expect(screen.getByText('Lightweight floor')).toBeInTheDocument();
  });

  it('leaves the top rim to the Top group', () => {
    render(<BaseSection />);

    expect(screen.queryByText('Top rim')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Stacking lip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Lip notches' })).not.toBeInTheDocument();
  });

  it('plays a clip of the magnet holes from the dot beside their toggle', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Magnet holes' }));
    expect(screen.getByText(en['binDesigner.featureTip.magnetHoles'])).toBeInTheDocument();
  });

  it('plays a clip of the screw holes from the dot beside their toggle', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Screw holes' }));
    expect(screen.getByText(en['binDesigner.featureTip.screwHoles'])).toBeInTheDocument();
  });

  it('plays a clip of the lightweight floor from the dot beside its toggle', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Lightweight floor' }));
    expect(screen.getByText(en['binDesigner.featureTip.lightweightFloor'])).toBeInTheDocument();
  });

  describe('body type', () => {
    it('offers the archetypes as one exclusive choice', () => {
      render(<BaseSection />);

      const group = screen.getByRole('radiogroup', { name: 'Body type' });
      const tiles = within(group).getAllByRole('radio');
      const chosen = tiles.filter((tile) => tile.getAttribute('aria-checked') === 'true');

      expect(tiles).toHaveLength(6);
      expect(chosen).toHaveLength(1);
    });

    it('switches the archetype on click', async () => {
      const user = userEvent.setup();
      render(<BaseSection />);

      await user.click(screen.getByText('Spacer'));

      expect(useDesignerStore.getState().params.base.spacer).toBe(true);
    });

    it('unlocks Mounting outside the Nesting body card without enabling hardware', async () => {
      const user = userEvent.setup();
      render(<BaseSection />);
      await user.click(screen.getByRole('radio', { name: 'Nesting' }));
      expect(useDesignerStore.getState().params.base.trayBottom?.floorAtBed).toBe(true);
      const bodyTypes = screen.getByRole('radiogroup', { name: 'Body type' });
      expect(
        within(bodyTypes).queryByRole('switch', { name: 'Magnet holes' })
      ).not.toBeInTheDocument();
      expect(screen.getByText('Mounting')).toBeInTheDocument();
      const magnets = screen.getByRole('switch', { name: 'Magnet holes' });
      expect(magnets).not.toBeChecked();
      expect(magnets).toBeEnabled();
      expect(screen.queryByRole('switch', { name: 'Screw holes' })).not.toBeInTheDocument();
      expect(screen.queryByText('Clearance above the bin below')).not.toBeInTheDocument();
      await user.click(magnets);
      expect(magnets).toBeChecked();
      expect(useDesignerStore.getState().params.base.style).toBe('lid');
      expect(useDesignerStore.getState().params.base.trayBottom?.floorAtBed).toBe(true);
      expect(useDesignerStore.getState().params.base.trayBottom?.attachment).toBe('magnetic');
      await user.click(magnets);
      expect(useDesignerStore.getState().params.base.trayBottom?.attachment).toBe('friction');
    });

    it("shows only the chosen archetype's own options", async () => {
      const user = userEvent.setup();
      render(<BaseSection />);

      // The tray's mating controls belong to the tray, not to a row trailing
      // the whole section.
      expect(screen.queryByLabelText('Attachment')).not.toBeInTheDocument();

      await user.click(screen.getByText('Lid base'));

      expect(screen.getByLabelText('Attachment')).toBeInTheDocument();
    });

    it('offers a Lid base only the joints that fit over the lip below', async () => {
      const user = userEvent.setup();
      render(<BaseSection />);
      await user.click(screen.getByText('Lid base'));

      const picker = within(screen.getByLabelText('Attachment'));
      for (const name of ['Friction', 'Click rails', 'Magnetic']) {
        expect(picker.getByText(name)).toBeInTheDocument();
      }
      expect(picker.queryByText('Sliding')).not.toBeInTheDocument();
      expect(picker.queryByText('Hinged')).not.toBeInTheDocument();
    });
  });

  describe('subsections that do not apply', () => {
    it('drops the Mounting and Feet controls on a flat base but keeps them named', () => {
      // A flat base has no socket to drill or stand a foot on. The controls go,
      // and nothing is concealed by that (the engine clears what it disables),
      // but the heading and a reason stay: a control that simply vanishes
      // between one body type and the next is the confusing version of hiding.
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' } },
      });
      render(<BaseSection />);

      expect(screen.queryByRole('switch', { name: 'Magnet holes' })).not.toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: 'Half sockets' })).not.toBeInTheDocument();

      expect(screen.getByText('Mounting')).toBeInTheDocument();
      expect(screen.getByText('Feet')).toBeInTheDocument();
      expect(screen.getAllByText(/flat base/i).length).toBeGreaterThan(0);
    });

    it('drops the Mounting controls on a spacer, which has no floor to hold hardware', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } },
      });
      render(<BaseSection />);

      expect(screen.queryByRole('switch', { name: 'Magnet holes' })).not.toBeInTheDocument();
      expect(screen.getByText('Mounting')).toBeInTheDocument();
      expect(screen.getByText(/spacer has no floor to hold a magnet/i)).toBeInTheDocument();

      // A spacer still stands on feet, so that family keeps its controls.
      expect(screen.getByRole('switch', { name: 'Half sockets' })).toBeInTheDocument();
    });

    it('names the Nesting body, not a lid base, where it rules out sockets and shelling', async () => {
      const user = userEvent.setup();
      render(<BaseSection />);
      await user.click(screen.getByRole('radio', { name: 'Nesting' }));

      expect(screen.getByText('A Nesting base has no sockets')).toBeInTheDocument();
      expect(screen.getByText('Nothing to shell through on a Nesting base')).toBeInTheDocument();
      expect(screen.queryByText(en['binDesigner.lidBaseDisablesHalfSockets'])).toBeNull();
      expect(screen.queryByText(en['binDesigner.lidBaseDisablesShelling'])).toBeNull();
    });

    it('keeps every family on an ordinary bin', () => {
      render(<BaseSection />);

      expect(screen.getByText('Mounting')).toBeInTheDocument();
      expect(screen.getByText('Feet')).toBeInTheDocument();
      expect(screen.getByText('Floor')).toBeInTheDocument();
    });
  });

  describe('lightweight relief mode', () => {
    it('is hidden while the feature is off', () => {
      render(<BaseSection />);

      expect(screen.queryByLabelText('Lightweight mode')).not.toBeInTheDocument();
    });

    it('appears under the toggle once the feature is on', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } },
      });
      render(<BaseSection />);

      expect(screen.getByLabelText('Lightweight mode')).toBeInTheDocument();
    });

    // The reachability guarantee, rebuilt: the mode used to sit outside the
    // toggle purely so a scooped bin could reach the underside relief that IS
    // allowed. Nesting it would have stranded that bin, so the blocked toggle
    // offers the way through instead.
    it('offers a way to the underside relief when the interior one is blocked', async () => {
      const user = userEvent.setup();
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, scoop: { enabled: true, radius: 'auto' } },
      });
      render(<BaseSection />);

      expect(screen.getByRole('switch', { name: 'Lightweight floor' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Use underside relief' }));

      const base = useDesignerStore.getState().params.base;
      expect(base.lightweight).toBe(true);
      expect(base.lightweightMode).toBe('underside');
      // The scoop the interior relief would have ruled out survives, which is
      // the whole point of reaching for the underside one.
      expect(useDesignerStore.getState().params.scoop.enabled).toBe(true);
    });

    it('shows the foot wall slider in the underside mode only', async () => {
      const show = (base: Partial<typeof DEFAULT_BIN_PARAMS.base>): void => {
        useDesignerStore.setState({
          params: {
            ...DEFAULT_BIN_PARAMS,
            base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true, ...base },
          },
        });
      };
      show({});
      render(<BaseSection />);
      await userEvent.click(screen.getByRole('button', { name: 'Customize' }));
      expect(screen.queryByRole('slider', { name: 'Foot wall thickness' })).not.toBeInTheDocument();

      act(() => show({ lightweightMode: 'underside' }));
      const slider = screen.getByRole('slider', { name: 'Foot wall thickness' });
      expect(slider).toHaveAttribute('min', '0.4');
      expect(slider).toHaveAttribute('max', '3');
      expect(slider).toHaveValue('3');
      expect(slider).toHaveAccessibleDescription('Strongest feet, for heavy contents');
      expect(screen.getByText(/multiple of your nozzle size/)).toBeInTheDocument();

      expect(screen.queryByText(/Detect thin wall/)).not.toBeInTheDocument();

      act(() => show({ lightweightMode: 'underside', footWallThickness: 0.4 }));
      expect(screen.getByText(/Detect thin wall/)).toBeInTheDocument();
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      expect(useDesignerStore.getState().params.base.footWallThickness).toBe(0.6);
      expect(screen.queryByText(/Detect thin wall/)).not.toBeInTheDocument();
    });

    // Each change to the design paints a draft with solid feet first, so a
    // change during the drag makes the hollow feet look solid (#7642).
    it('changes the foot wall when the drag ends, not during it', async () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: {
            ...DEFAULT_BIN_PARAMS.base,
            lightweight: true,
            lightweightMode: 'underside',
            footWallThickness: 2,
          },
        },
      });
      render(<BaseSection />);
      if (screen.queryByRole('slider', { name: 'Foot wall thickness' }) === null) {
        await userEvent.click(screen.getByRole('button', { name: 'Customize' }));
      }
      const slider = screen.getByRole('slider', { name: 'Foot wall thickness' });
      vi.spyOn(slider.parentElement as HTMLElement, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 284, 32)
      );
      const before = useDesignerStore.getState();

      fireEvent.pointerDown(slider, { clientX: 172, pointerId: 1 });
      for (const [clientX, value] of [
        [132, '1.6'],
        [72, '1'],
      ] as const) {
        fireEvent.pointerMove(slider, { clientX, pointerId: 1 });
        fireEvent.change(slider, { target: { value } });
      }
      expect(useDesignerStore.getState().params).toBe(before.params);
      expect(useDesignerStore.getState().generation.epoch).toBe(before.generation.epoch);

      fireEvent.pointerUp(slider, { clientX: 72, pointerId: 1 });
      expect(useDesignerStore.getState().params.base.footWallThickness).toBe(1);
      expect(useDesignerStore.getState().generation.epoch).toBe(before.generation.epoch + 1);
    });

    it('offers no such action when nothing is blocking the feature', () => {
      render(<BaseSection />);

      expect(
        screen.queryByRole('button', { name: 'Use underside relief' })
      ).not.toBeInTheDocument();
    });
  });

  // The foot lattice is a power-user setting at its default on nearly every
  // bin, so it is folded away — but a wrong lattice leaves the bin perched on
  // the ridges between pockets, so a non-default value must never be the thing
  // that got hidden.
  describe('foot lattice disclosure', () => {
    it('is collapsed at the default, showing only the summary', () => {
      render(<BaseSection />);

      expect(screen.getAllByText('On grid').length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /Foot lattice/ })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      expect(screen.getByLabelText('Width axis').closest('[inert]')).not.toBeNull();
    });

    it('opens on click', async () => {
      const user = userEvent.setup();
      render(<BaseSection />);

      await user.click(screen.getByRole('button', { name: /Foot lattice/ }));

      expect(screen.getByLabelText('Width axis')).toBeInTheDocument();
      expect(screen.getByLabelText('Depth axis')).toBeInTheDocument();
    });

    it('force-opens a non-default lattice rather than hiding it', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, footLatticeX: 'half' },
        },
      });
      render(<BaseSection />);

      expect(screen.getByRole('button', { name: /Foot lattice/ })).toHaveAttribute(
        'aria-expanded',
        'true'
      );
      expect(screen.getByLabelText('Width axis')).toBeInTheDocument();
      expect(screen.getByLabelText('Width axis').closest('[inert]')).toBeNull();
    });

    // Half sockets seat at either offset, so the lattice has nothing left to
    // decide. It goes away entirely and the reason moves to the control that
    // caused it, where the user can act on it.
    it('disappears when half sockets make it inert, explaining itself at the cause', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true, footLatticeX: 'half' },
        },
      });
      render(<BaseSection />);

      expect(screen.queryByText(/Foot lattice/)).not.toBeInTheDocument();
      expect(screen.getByText(/Half sockets already seat at either offset/)).toBeInTheDocument();
    });

    // The other two causes are decided over in Shape, where there is no local
    // control to hang the reason off. Without a note here the control would
    // simply be missing, which is the confusing version of hiding it.
    it('still explains itself when the cause is a fractional bin, not half sockets', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 2.5, depth: 2.5 },
      });
      render(<BaseSection />);

      expect(screen.queryByText(/Foot lattice/)).not.toBeInTheDocument();
      expect(screen.getByText(/A fractional axis keeps the on-grid lattice/)).toBeInTheDocument();
    });
  });
});

/** The Customize disclosure whose folded summary reads `summary`. */
function customizeNextTo(summary: string): HTMLElement {
  const button = screen
    .getAllByRole('button', { name: 'Customize' })
    .find((b) => b.parentElement?.textContent?.includes(summary));
  if (!button) throw new Error(`no Customize next to ${summary}`);
  return button;
}

describe('BaseSection magnet press-fit options', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' } },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('plays a clip of the crush ribs, with their explanation under it', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(customizeNextTo('ø6 × 2mm magnet'));
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Crush ribs' }));
    expect(screen.getByText(en['binDesigner.featureTip.magnetCrushRibs'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.base.magnetCrushRibsHint'])).toBeInTheDocument();
  });

  it('stores crush ribs as present-or-absent, never false', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(customizeNextTo('ø6 × 2mm magnet'));
    const ribs = screen.getByRole('switch', { name: 'Crush ribs' });
    expect(ribs).not.toBeChecked();

    await user.click(ribs);
    expect(useDesignerStore.getState().params.base.magnetCrushRibs).toBe(true);

    await user.click(ribs);
    expect(useDesignerStore.getState().params.base).not.toHaveProperty('magnetCrushRibs');
  });

  it('shows the magnet, its clearance and the hole that they make', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(customizeNextTo('ø6 × 2mm magnet'));
    expect(screen.getByRole('button', { name: 'Magnet diameter: 6 mm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clearance: 0.5 mm' })).toBeInTheDocument();
    expect(screen.getByText('Hole: 6.5mm')).toBeInTheDocument();
  });

  it('offers the chamfer, and explains why a lightweight base cannot take it', async () => {
    const user = userEvent.setup();
    render(<BaseSection />);
    await user.click(customizeNextTo('ø6 × 2mm magnet'));
    const chamfer = screen.getByRole('switch', { name: 'Chamfered mouth' });
    expect(chamfer).toBeEnabled();
    await user.click(chamfer);
    expect(useDesignerStore.getState().params.base.magnetChamfer).toBe(true);

    act(() => {
      useDesignerStore.setState((s) => ({
        params: { ...s.params, base: { ...s.params.base, lightweight: true } },
      }));
    });
    expect(screen.getByRole('switch', { name: 'Chamfered mouth' })).toBeDisabled();
    expect(screen.getByText(/too little wall around each hole/)).toBeInTheDocument();
  });
});

describe('BaseSection corner-only holes', () => {
  const withBase = (base: Partial<typeof DEFAULT_BIN_PARAMS.base>) =>
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, ...base } },
      ui: { ...DEFAULT_UI_STATE },
    });

  it('stores the choice as present-or-absent, never false', async () => {
    withBase({ style: 'screw' });
    const user = userEvent.setup();
    render(<BaseSection />);
    const corners = screen.getByRole('switch', { name: 'Corners only' });
    expect(corners).not.toBeChecked();

    await user.click(corners);
    expect(useDesignerStore.getState().params.base.cornerHolesOnly).toBe(true);

    await user.click(corners);
    expect(useDesignerStore.getState().params.base.cornerHolesOnly).toBeUndefined();
  });

  it('is offered only while the base drills magnet or screw holes', () => {
    withBase({ style: 'standard' });
    render(<BaseSection />);
    expect(screen.queryByRole('switch', { name: 'Corners only' })).not.toBeInTheDocument();

    act(() => withBase({ style: 'magnet' }));
    expect(screen.getByRole('switch', { name: 'Corners only' })).toBeInTheDocument();
  });
});
