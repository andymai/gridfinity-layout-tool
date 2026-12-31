import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gridUnits, heightUnits } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer';
import { createTestBin } from '@/test/testUtils';
import { expectModalHoldsKeyboard } from '@/test/modalKeyboard';
import type { StackLimit, SteppedStackPlan } from '../../../domain/steppedStack';
import { useSteppedStack } from '../../../hooks/useSteppedStack';
import { SteppedStackDialog } from './SteppedStackDialog';

vi.mock('../../../hooks/useSteppedStack');

const params: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 4,
  height: 3,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lowFront: { side: 'front', heightMm: 10, angleDeg: 60 },
};

const planOf = (
  tiers: number,
  limit: StackLimit | null = null,
  canTip = false
): SteppedStackPlan => ({
  side: 'front',
  limit,
  tiers: Array.from({ length: tiers }, (_, i) => ({
    rect: {
      x: gridUnits(0),
      y: gridUnits(i + 1),
      width: gridUnits(2),
      depth: gridUnits(3 - i),
      height: heightUnits(3),
    },
    params: { ...params, depth: 3 - i },
    layerIndex: i + 1,
    canTip,
  })),
});

const build = vi.fn(() => Promise.resolve(true));
const onClose = vi.fn();

function show(
  plan: SteppedStackPlan | null,
  isLoading = false,
  design: BinParams | null = isLoading ? null : params
): void {
  vi.mocked(useSteppedStack).mockReturnValue({
    params: design,
    plan,
    isLoading,
    build,
  });
  render(<SteppedStackDialog bin={createTestBin()} onClose={onClose} />);
}

const confirm = (): HTMLElement => screen.getByRole('button', { name: 'Build stack' });

beforeEach(() => {
  vi.clearAllMocks();
  build.mockImplementation(() => Promise.resolve(true));
});

describe('SteppedStackDialog', () => {
  it('starts at three bins and builds the number that the maker picks', async () => {
    show(planOf(3));
    expect(screen.getByRole('radio', { name: '3' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: '4' }));
    fireEvent.click(confirm());
    expect(build).toHaveBeenCalledWith(4);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('draws as many bins as the maker picks', () => {
    show(planOf(3));
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(screen.getByRole('img', { name: /2 bins/ })).toBeInTheDocument();
  });

  it('turns off the numbers that do not fit and says why', () => {
    show(planOf(1, 'height'));
    expect(screen.getByRole('radio', { name: '2' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '3' })).toBeDisabled();
    expect(screen.getByText('No more bins fit under the top of the drawer.')).toBeInTheDocument();
  });

  it('offers no build when not one bin fits on top', () => {
    show(planOf(0, 'occupied'));
    expect(screen.queryByRole('button', { name: 'Build stack' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText(/Another bin stands on this one/)).toBeInTheDocument();
  });

  it('says that the design did not load, which is not the same as a stack that does not fit', () => {
    show(null, false, null);
    expect(screen.getByText('Failed to load design')).toBeInTheDocument();
    expect(screen.queryByText('A stepped stack does not fit here.')).not.toBeInTheDocument();
  });

  it('says that a stack does not fit when the design takes none', () => {
    show(null);
    expect(screen.getByText('A stepped stack does not fit here.')).toBeInTheDocument();
  });

  it('shows no reason while the design loads', () => {
    show(null, true);
    expect(screen.queryByText('A stepped stack does not fit here.')).not.toBeInTheDocument();
  });

  it('warns about a slope that lets the bin tip', () => {
    show(planOf(3, null, true));
    expect(screen.getByText(/can tip/)).toBeInTheDocument();
  });

  it('stays open when the build fails', async () => {
    build.mockImplementation(() => Promise.resolve(false));
    show(planOf(3));
    fireEvent.click(confirm());
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open while it builds, because a build that started adds its bins', async () => {
    let finish: (built: boolean) => void = () => {};
    build.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    show(planOf(3));
    fireEvent.click(confirm());
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    finish(true);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('holds the keyboard', async () => {
    show(planOf(3));
    await expectModalHoldsKeyboard(onClose);
  });
});
