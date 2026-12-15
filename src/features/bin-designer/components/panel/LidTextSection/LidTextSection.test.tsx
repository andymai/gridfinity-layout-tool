import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LidTextSection } from './LidTextSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resolveLidTextStyle } from '@/features/bin-designer/types';
import en from '@/i18n/locales/en';

function resetStore(overrides: Partial<typeof DEFAULT_BIN_PARAMS> = {}) {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, ...overrides },
    ui: { ...DEFAULT_UI_STATE },
  });
}

/** The style controls sit in the caption's style row, closed at first. */
function openStyleRow(): void {
  // The section's play dot is a collapsed button too.
  const row = screen
    .getAllByRole('button', { expanded: false })
    .find((button) => !button.getAttribute('aria-label')?.startsWith('Watch a clip'));
  if (row === undefined) throw new Error('no closed style row');
  fireEvent.click(row);
}

describe('LidTextSection style row (#5828)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('shows shared style when the caption has no style of its own', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses' },
    });
    const { unmount } = render(<LidTextSection />);
    expect(screen.getByRole('button', { name: 'Finish and position' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    unmount();

    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses', lidStyle: {} },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
  });

  it('names the finish and position once the caption has its own style', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses', lidStyle: { mode: 'emboss', anchor: 'top-left' } },
    });
    render(<LidTextSection />);
    expect(screen.getByRole('button', { name: 'Emboss, Top left' })).toBeInTheDocument();
  });

  it('shows no style row before there is a caption', () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('switch', { name: 'Lid text' }));
    expect(screen.queryByRole('button', { name: 'Finish and position' })).not.toBeInTheDocument();
  });

  it('opens and closes finish, position and rotation', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses' },
    });
    render(<LidTextSection />);
    expect(screen.queryByRole('radiogroup', { name: 'Finish' })).not.toBeInTheDocument();
    const row = screen.getByRole('button', { name: 'Finish and position' });
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('radiogroup', { name: 'Finish' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Lid text position' })).toBeInTheDocument();
    expect(screen.getByText('Position')).toBeVisible();
    expect(screen.getByRole('radiogroup', { name: 'Rotation' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '90°' }));
    expect(useDesignerStore.getState().params.surfaceText?.lidTextRotation).toBe(90);
    fireEvent.click(row);
    expect(screen.queryByRole('radiogroup', { name: 'Finish' })).not.toBeInTheDocument();
  });

  it('picking a finish names it in the row', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: { lidText: 'Fuses' },
    });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Emboss' }));
    const anchor = DEFAULT_BIN_PARAMS.textDefaults.anchor;
    const position = anchor.charAt(0).toUpperCase() + anchor.slice(1).replace('-', ' ');
    expect(screen.getByRole('button', { name: `Emboss, ${position}` })).toBeInTheDocument();
  });

  it('reset makes the caption follow the shared look', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      surfaceText: {
        lidText: 'Fuses',
        lidTextRotation: 90,
        lidStyle: { mode: 'emboss', anchor: 'top-left' },
      },
    });
    render(<LidTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Emboss, Top left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

    const { params } = useDesignerStore.getState();
    expect(params.surfaceText?.lidStyle).toBeUndefined();
    expect(params.surfaceText?.lidTextRotation).toBe(90);
    expect(resolveLidTextStyle(params.textDefaults, params.surfaceText)).toEqual(
      params.textDefaults
    );
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });
});

describe('LidTextSection (#2695)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('plays a clip of lid text from the dot beside its toggle', async () => {
    resetStore({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    const user = userEvent.setup();
    render(<LidTextSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Lid text' }));
    expect(screen.getByText(en['binDesigner.featureTip.lidText'])).toBeInTheDocument();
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
    openStyleRow();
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
    openStyleRow();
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
    openStyleRow();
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
    openStyleRow();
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
    openStyleRow();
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
    openStyleRow();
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

  it('offers Flat for lid text on a multi-color design, leaving its color to Typography', () => {
    resetStore({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'flat' },
      featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      surfaceText: { lidText: 'Cables' },
    });
    render(<LidTextSection />);
    openStyleRow();
    const finish = within(screen.getByRole('radiogroup', { name: 'Finish' }));
    expect(finish.getByRole('radio', { name: 'Flat' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('button', { name: /^Text color:/ })).not.toBeInTheDocument();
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
