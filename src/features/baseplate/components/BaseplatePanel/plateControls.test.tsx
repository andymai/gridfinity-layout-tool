import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { buildFullParams } from '../../utils/buildFullParams';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { DimensionsSection } from './DimensionsSection';
import { PLATE_CONTROL, paddingControl } from './plateControls';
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
