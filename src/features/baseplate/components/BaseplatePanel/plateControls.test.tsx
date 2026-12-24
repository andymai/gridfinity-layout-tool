import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLabsStore } from '@/core/store/labs';
import { useLayoutStore } from '@/core/store/layout';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { buildFullParams } from '../../utils/buildFullParams';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { DimensionsSection } from './DimensionsSection';
import { BaseplatePanel } from './BaseplatePanel';
import { PLATE_CONTROL, paddingControl, partsOfSettings } from './plateControls';
import { SplitViewStrip } from './SplitViewStrip';

const jump = async (controlId: string): Promise<void> =>
  act(async () => void (await jumpToHelpTarget({ surface: 'baseplate', controlId })));
const sync = (syncWithLayout: boolean): void =>
  useLayoutStore.setState(({ layout }) => ({
    layout: { ...layout, baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout } },
  }));

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  Element.prototype.scrollIntoView = vi.fn();
});

describe('a jump into the panel puts the keyboard', () => {
  it.each([
    [PLATE_CONTROL.size, 'Width (u)'],
    [paddingControl('left'), 'Left'],
    [paddingControl('back'), 'Back'],
  ])('in the field of %s', async (controlId, label) => {
    sync(false);
    render(<DimensionsSection />);
    await jump(controlId);
    expect(document.activeElement?.tagName).toBe('INPUT');
    expect(document.activeElement).toHaveAccessibleName(label);
  });

  it('on the sync switch', async () => {
    sync(true);
    render(<DimensionsSection />);
    await jump(PLATE_CONTROL.sync);
    expect(document.activeElement).toHaveAccessibleName('Sync with layout');
  });

  it('on the selected piece of the map', async () => {
    const params = buildFullParams(DEFAULT_BASEPLATE_PARAMS, 4, 2, 42, 'end', 'end');
    render(
      <SplitViewStrip
        tiling={computeBaseplateTiling(params, 100)}
        {...{ gridUnitMm: 42, gridUnitMmY: 42, printBedSize: 100 }}
        {...{ fractionalEdgeX: 'end', fractionalEdgeY: 'end' }}
        {...{ hoveredPieceLabel: null, selectedPieceLabel: 'B1' }}
        {...{ onHoverPiece: vi.fn(), onSelectPiece: vi.fn(), onChangeSplit: vi.fn() }}
      />
    );
    await jump(PLATE_CONTROL.pieces);
    expect(document.activeElement).toHaveAccessibleName('Piece B1');
  });
});

describe('the mouse on a setting', () => {
  const lit = () => useBaseplatePageStore.getState().litParts;
  const restOn = (el: HTMLElement): void => {
    fireEvent.pointerOver(el, { pointerType: 'mouse' });
    act(() => void vi.advanceTimersByTime(200));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    sync(false);
  });
  afterEach(() => vi.useRealTimers());

  it('lights the part that it is for, and nothing once it leaves', () => {
    useLabsStore.getState().enableFeature('model_editing');
    render(<BaseplatePanel />);
    restOn(screen.getByRole('spinbutton', { name: 'Left' }));
    expect(lit()).toEqual(['padding:left']);
    restOn(screen.getByRole('spinbutton', { name: 'Width (u)' }));
    expect(lit()).toEqual(['grid']);
    restOn(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(lit()).toEqual([]);
  });

  it('lights nothing without the Labs flag', () => {
    render(<BaseplatePanel />);
    restOn(screen.getByRole('spinbutton', { name: 'Left' }));
    expect(lit()).toEqual([]);
  });

  it('goes by the innermost setting that has a part', () => {
    expect(partsOfSettings([paddingControl('back'), PLATE_CONTROL.padding])).toEqual([
      'padding:back',
    ]);
    expect(partsOfSettings(['bp-other', PLATE_CONTROL.padding])).toHaveLength(4);
    expect(partsOfSettings([PLATE_CONTROL.pieces])).toEqual([]);
  });
});
