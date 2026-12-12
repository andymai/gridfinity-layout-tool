import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { LidTextSection } from './LidTextSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';

function resetStore(overrides: Partial<typeof DEFAULT_BIN_PARAMS> = {}) {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, ...overrides },
    ui: { ...DEFAULT_UI_STATE },
  });
}

describe('LidTextSection (#2695)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('reveals the text input only after the toggle is switched on', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    render(<LidTextSection />);
    expect(screen.getByText('Lid text')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Lid text' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    expect(screen.getByRole('textbox', { name: 'Lid text' })).toBeInTheDocument();
  });

  it('opens expanded when the design already has lid text', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('textbox', { name: 'Lid text' })).toBeInTheDocument();
  });

  it('offers rotation only once there is a caption to turn', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    const { unmount } = render(<LidTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    expect(screen.queryByRole('radiogroup', { name: 'Rotation' })).not.toBeInTheDocument();
    unmount();

    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('radiogroup', { name: 'Rotation' })).toBeInTheDocument();
  });

  it('commits the typed text to surfaceText.lidText on blur', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    const input = screen.getByRole('textbox', { name: 'Lid text' });
    fireEvent.change(input, { target: { value: 'Cables' } });
    fireEvent.blur(input);
    expect(useDesignerStore.getState().params.surfaceText?.lidText).toBe('Cables');
  });

  it('clears lid text and collapses when toggled off', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    expect(useDesignerStore.getState().params.surfaceText?.lidText).toBeUndefined();
    expect(screen.queryByRole('textbox', { name: 'Lid text' })).not.toBeInTheDocument();
  });

  it('collapses an opened-but-empty toggle when the active design switches', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    expect(screen.getByRole('textbox', { name: 'Lid text' })).toBeInTheDocument();

    act(() => {
      useDesignerStore.setState({ currentDesignId: 'another-design' });
    });
    expect(screen.queryByRole('textbox', { name: 'Lid text' })).not.toBeInTheDocument();
  });

  it('shows the mode and position pickers only when text is present', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    const { unmount } = render(<LidTextSection />);
    expect(screen.queryByRole('radio', { name: 'Emboss' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Lid text position' })).not.toBeInTheDocument();
    unmount();

    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('radio', { name: 'Emboss' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Lid text position' })).toBeInTheDocument();
  });

  it("picking a mode writes the LID's own style, leaving the walls alone", () => {
    // The control sits under the lid's caption and reads as being about the
    // lid. Pointing it at the shared style changed all four walls to emboss
    // because someone embossed their lid.
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables', walls: { front: 'Cables' } },
    });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Emboss' }));
    const { surfaceText } = useDesignerStore.getState().params;
    expect(surfaceText?.lidStyle?.mode).toBe('emboss');
    expect(surfaceText?.allWallsStyle?.mode).toBeUndefined();
  });

  it('lid position writes the lid anchor', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: {
        lidText: 'Fuses',
        lidStyle: { mode: 'emboss' },
        walls: { front: 'Fuses' },
      },
    });
    render(<LidTextSection />);
    const position = screen.getByRole('radiogroup', { name: 'Lid text position' });
    // Otherwise the setter's no-op guard would swallow the click.
    expect(DEFAULT_BIN_PARAMS.textDefaults.anchor).not.toBe('top-left');

    fireEvent.click(within(position).getByRole('radio', { name: 'Top left' }));
    const { surfaceText } = useDesignerStore.getState().params;
    expect(surfaceText?.lidStyle).toEqual({ mode: 'emboss', anchor: 'top-left' });
    expect(surfaceText?.allWallsStyle?.anchor).toBeUndefined();
    expect(within(position).getByRole('radio', { name: 'Top left' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('pushes no undo entry when the current position is picked again', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses', lidStyle: { anchor: 'top-left' } },
    });
    render(<LidTextSection />);
    const before = useDesignerStore.getState().params;
    const position = screen.getByRole('radiogroup', { name: 'Lid text position' });
    fireEvent.click(within(position).getByRole('radio', { name: 'Top left' }));
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('shows the stencil note in through-cut mode', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables', lidStyle: { mode: 'through-cut' } },
    });
    render(<LidTextSection />);
    expect(screen.getByText(/stencil/i)).toBeInTheDocument();
  });

  it('replaces the input with a reason under a full stack grid', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true },
    });
    render(<LidTextSection />);
    expect(screen.queryByRole('textbox', { name: 'Lid text' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Not available with a full stack grid/i)).toBeInTheDocument();
  });

  it('switches to a lip-only top from the full stack grid reason', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true },
    });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('button', { name: /Use stacking lip only/ }));
    expect(useDesignerStore.getState().params.lid.stackLipOnly).toBe(true);
    expect(screen.getByRole('switch', { name: 'Lid text' })).toBeEnabled();
  });

  it('allows text on a lip-only stack top and says where it lands (#2930)', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true, stackLipOnly: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('textbox', { name: 'Lid text' })).toBeInTheDocument();
    expect(screen.queryByText(/full stack grid/i)).not.toBeInTheDocument();
    expect(screen.getByText(/recessed floor inside the lip/i)).toBeInTheDocument();
  });

  it('warns that embossed text blocks stacking on a lip-only top (#2930)', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true, stackLipOnly: true },
      surfaceText: { lidText: 'Cables', lidStyle: { mode: 'emboss' } },
    });
    render(<LidTextSection />);
    expect(screen.getByText(/won’t seat flat/i)).toBeInTheDocument();
  });

  it('offers Flat for lid text on a multi-color design', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'flat' },
      featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    const finish = within(screen.getByRole('radiogroup', { name: 'Finish' }));
    expect(finish.getByRole('radio', { name: 'Flat' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: /^Text color:/ })).toBeInTheDocument();
  });

  it('does not warn about embossed text on a plain flat top', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Cables', lidStyle: { mode: 'emboss' } },
    });
    render(<LidTextSection />);
    expect(screen.queryByText(/won’t seat flat/i)).not.toBeInTheDocument();
  });

  it('replaces the input with a reason for custom-shape (cellMask) bins', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      // Partial 2×2 half-cell mask on a 1×1 bin — one corner missing.
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    });
    render(<LidTextSection />);
    expect(screen.queryByRole('textbox', { name: 'Lid text' })).not.toBeInTheDocument();
    expect(screen.getByText('Not available for custom-shape bins.')).toBeInTheDocument();
  });

  it('shows the tray-floor hint when the tray is active', () => {
    resetStore({
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        enabled: true,
        tray: { ...DEFAULT_BIN_PARAMS.lid.tray, enabled: true },
      },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    expect(screen.getByText(/Text is placed on the tray floor/)).toBeInTheDocument();
  });
});
