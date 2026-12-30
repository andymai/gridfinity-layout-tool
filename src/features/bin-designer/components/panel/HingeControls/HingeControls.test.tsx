import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HingeControls } from './HingeControls';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types/lid';
import type { BinParams, LidGripConfig, LidHingeConfig } from '@/features/bin-designer/types';

/**
 * `hinge` is left ABSENT by default, because that is what a design which has
 * never used a hinge actually carries (see `LidConfig.hinge`), so the component
 * has to render from the resolved fallback rather than a stored object.
 */
function renderControls(
  hinge?: Partial<LidHingeConfig>,
  over: Partial<BinParams> = {},
  grip: Partial<LidGripConfig> = {}
) {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      ...over,
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        enabled: true,
        attachment: 'hinge',
        grip: { ...DEFAULT_BIN_PARAMS.lid.grip, ...grip },
        ...(hinge ? { hinge: { ...DEFAULT_LID_HINGE_CONFIG, ...hinge } } : {}),
      },
    },
    ui: { ...DEFAULT_UI_STATE },
  });
  render(<HingeControls />);
}

describe('HingeControls', () => {
  beforeEach(() => {
    useDesignerStore.setState({ params: DEFAULT_BIN_PARAMS, ui: { ...DEFAULT_UI_STATE } });
  });

  it('renders from the factory config when the design stores none', () => {
    renderControls();
    expect(screen.getByRole('radio', { name: 'Back' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Snap' })).toBeChecked();
  });

  it('names the magnet and where to change it, only while magnets hold the lid shut', () => {
    renderControls({ catchMode: 'magnets' });
    expect(screen.getByText('ø6 × 2mm magnet. Change it in Fine tuning.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Snap' }));
    expect(screen.queryByText(/magnet\./)).toBeNull();
  });

  it('writes the chosen wall through to the design', () => {
    renderControls();
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    expect(useDesignerStore.getState().params.lid.hinge?.side).toBe('left');
  });

  it('moves a grip that sits only on the free edge along with the hinge', () => {
    const lift = { front: true, back: false, left: false, right: false };
    renderControls(
      { side: 'back' },
      {},
      { mode: 'scallop', binDip: true, coverage: 70, sides: lift }
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Front' }));
    const { lid } = useDesignerStore.getState().params;
    expect(lid.hinge?.side).toBe('front');
    expect(lid.grip).toEqual({
      ...DEFAULT_BIN_PARAMS.lid.grip,
      mode: 'scallop',
      binDip: true,
      coverage: 70,
      sides: { front: false, back: true, left: false, right: false },
    });
  });

  it.each([
    ['more walls than the free edge', { front: true, back: false, left: true, right: false }],
    ['a wall beside the hinge', { front: false, back: false, left: true, right: false }],
    ['no wall', { front: false, back: false, left: false, right: false }],
  ])('leaves a grip on %s where the user put it', (_, sides) => {
    renderControls({ side: 'back' }, {}, { mode: 'chamfer', sides });
    fireEvent.click(screen.getByRole('radio', { name: 'Front' }));
    const { lid } = useDesignerStore.getState().params;
    expect(lid.hinge?.side).toBe('front');
    expect(lid.grip.sides).toEqual(sides);
  });

  it('writes the chosen catch through to the design', () => {
    renderControls();
    fireEvent.click(screen.getByRole('radio', { name: 'Nothing' }));
    expect(useDesignerStore.getState().params.lid.hinge?.catchMode).toBe('none');
  });

  it('quotes a pin length, and one that tracks the bin', () => {
    // The pin is hardware the user cuts themselves, so this is the one number
    // nobody can measure off the model — and it is wrong the moment it stops
    // tracking the wall it is bored through.
    renderControls(undefined, { width: 3 });
    const wide = screen.getByText(/filament offcut, cut to/);
    const wideMm = Number(/cut to ([\d.]+) mm/.exec(wide.textContent ?? '')?.[1]);

    renderControls(undefined, { width: 5 });
    const wider = screen.getAllByText(/filament offcut, cut to/).at(-1);
    const widerMm = Number(/cut to ([\d.]+) mm/.exec(wider?.textContent ?? '')?.[1]);

    expect(wideMm).toBeGreaterThan(0);
    expect(widerMm).toBeGreaterThan(wideMm);
  });

  it('quotes one pin per run when a cutout splits the hinge wall', () => {
    // A cutout costs the barrel its own span, not its wall — so the wall keeps
    // a knuckle group either side, and each group takes its own pin. Saying
    // "1 pin" here would be wrong in the one case the segmentation exists for.
    const off = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
    renderControls(
      { side: 'back' },
      {
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          front: off,
          back: { ...off, enabled: true, width: 30, depth: 60 },
          left: off,
          right: off,
        },
      }
    );
    expect(screen.getByText(/filament offcuts/)).toBeInTheDocument();
  });

  it('explains what each catch costs, not just what it is', () => {
    // The three catches are a real trade — nothing, a snap that needs no
    // hardware, and magnets that hold hardest but have to be bought — and the
    // picker's labels alone do not carry it.
    renderControls({ catchMode: 'magnets' });
    fireEvent.click(screen.getByRole('button', { name: /About Holds shut with/ }));
    expect(screen.getByText(/two magnets/)).toBeInTheDocument();
    expect(screen.getByText(/no hardware/)).toBeInTheDocument();
  });
});
