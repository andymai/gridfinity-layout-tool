import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { WallTextSection } from './WallTextSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import en from '@/i18n/locales/en';
import { resetTypeFontsForTest } from '@/shared/fonts/typeFontRegistry';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { serveTestFonts } from '@/test/testTypeMeasurer';
import { resetAllStores } from '@/test/testUtils';

/** A FeatureToggle's block: the switch row plus the reason text under it. */
function toggleBlock(name: string): HTMLElement {
  const block = screen.getByRole('switch', { name }).parentElement?.parentElement;
  if (!block) throw new Error(`no toggle block for ${name}`);
  return block;
}

describe('WallTextSection', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetTypeFontsForTest();
  });

  it('hides the inputs until the toggle is switched on', () => {
    render(<WallTextSection />);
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
    render(<WallTextSection />);
    expect(screen.getByRole('textbox', { name: 'Front wall text' })).toBeInTheDocument();
  });

  it('commits a wall string on blur, on the outside by default', () => {
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
    const input = screen.getByRole('textbox', { name: 'Front wall text' });
    fireEvent.change(input, { target: { value: 'Cables' } });
    fireEvent.blur(input);
    const st = useDesignerStore.getState().params.surfaceText;
    expect(st?.walls?.front).toBe('Cables');
    expect(st?.wallFaces?.front).toBeUndefined();
    const face = screen.getByRole('radiogroup', { name: 'Front wall text face' });
    expect(within(face).getByRole('radio', { name: 'Outside' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('collapses an opened-but-empty toggle when the active design switches', () => {
    render(<WallTextSection />);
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
    render(<WallTextSection />);
    // Auto-opened because text exists; toggling off clears every wall.
    fireEvent.click(screen.getByRole('switch', { name: 'Wall text' }));
    expect(useDesignerStore.getState().params.surfaceText?.walls).toBeUndefined();
    expect(useDesignerStore.getState().params.surfaceText?.wallStyles).toBeUndefined();
    expect(screen.queryByRole('textbox', { name: 'Front wall text' })).not.toBeInTheDocument();
  });

  it('shows mode + anchor pickers only when text is present', () => {
    const { unmount } = render(<WallTextSection />);
    expect(screen.queryByRole('radio', { name: 'Emboss' })).not.toBeInTheDocument();
    unmount();

    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    expect(screen.getByRole('radio', { name: 'Emboss' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Top left' })).toBeInTheDocument();
  });

  it('shows shared style when the caption has no style of its own', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        surfaceText: { walls: { front: 'Cables' }, allWallsStyle: {} },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Text color:/ })).not.toBeInTheDocument();
  });

  it('reset makes the caption follow the shared look', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        surfaceText: {
          walls: { front: 'Cables' },
          allWallsStyle: { mode: 'emboss', anchor: 'top-right' },
        },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Emboss, Top right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(useDesignerStore.getState().params.surfaceText).toEqual({ walls: { front: 'Cables' } });
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
  });

  it('keeps the outside and inside choice outside the style row', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    expect(screen.getByRole('button', { name: 'Finish and position' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('radiogroup', { name: 'Front wall text face' })).toBeInTheDocument();
  });

  it('anchor picker writes the anchor onto the wall style', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    // Not 'Bottom left': the default preset already anchors there, so the
    // setter's no-op guard would (correctly) swallow it and the test would
    // pass without the picker being wired to anything.
    fireEvent.click(screen.getByRole('radio', { name: 'Top right' }));
    expect(useDesignerStore.getState().params.surfaceText?.allWallsStyle?.anchor).toBe('top-right');
  });

  it('mode picker writes the wall style', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Emboss' }));
    expect(useDesignerStore.getState().params.surfaceText?.allWallsStyle?.mode).toBe('emboss');
  });

  it('replaces the inputs with a reason for polygon bins', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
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
    render(<WallTextSection />);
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
    render(<WallTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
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

  it('keeps the inside position outside the shared style row', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        surfaceText: { walls: { back: 'Spoons' }, wallFaces: { back: 'inside' } },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<WallTextSection />);
    const inside = screen.getByRole('radiogroup', { name: 'Inside wall text position' });
    fireEvent.click(within(inside).getByRole('radio', { name: 'Center' }));
    expect(useDesignerStore.getState().params.surfaceText?.insideStyle?.anchor).toBe('center');
    expect(screen.getByRole('button', { name: 'Finish and position' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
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
    render(<WallTextSection />);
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
    render(<WallTextSection />);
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
    render(<WallTextSection />);
    const inside = (wall: string): HTMLElement =>
      within(screen.getByRole('radiogroup', { name: `${wall} wall text face` })).getByRole(
        'radio',
        { name: 'Inside' }
      );
    expect(inside('Front')).toBeDisabled();
    expect(inside('Back')).toBeEnabled();
    // Said inline: a disabled segment takes no pointer, so a hover title would never show.
    expect(screen.getAllByText("The finger scoop covers this wall's inside face.")).toHaveLength(1);
  });

  it('says under the wall that its text meets the recess of the pull tab', async () => {
    serveTestFonts();
    const design = (recessHeight: number): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      pullTab: { ...DEFAULT_PULL_TAB, enabled: true, recessHeight },
      surfaceText: { walls: { front: 'Screws', back: 'Nuts' }, wallFaces: { front: 'inside' } },
    });
    useDesignerStore.setState({ params: design(40) });
    render(<WallTextSection />);
    const note =
      'Front wall: text meets the pull tab recess. Lower the recess height or move the text.';
    const hint = await screen.findByText(note);
    const front = screen.getByRole('textbox', { name: 'Front wall text' });
    expect(front.closest('.space-y-1')).toContainElement(hint);
    expect(screen.queryByText(/^Back wall: text meets/)).toBeNull();
    act(() => useDesignerStore.setState({ params: design(7) }));
    expect(screen.queryByText(note)).toBeNull();
  });

  it('plays a clip of wall text, with its placement note in the same card', () => {
    render(<WallTextSection />);
    expect(screen.queryByText(en['binDesigner.walls.text.hint'])).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Wall text' }));
    expect(screen.getByText(en['binDesigner.featureTip.wallText'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.walls.text.hint'])).toBeInTheDocument();
  });
});
