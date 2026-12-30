import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useToastStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import type { StoredBaseplateParams } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import type * as Dispatcher from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { useShownPlateParams } from '../../hooks/useShownPlateParams';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { DEFAULT_STACK_PRINT } from '../../utils/plateSwitches';
import { updateBaseplateParams } from '../BaseplatePanel/panelState';
import { PlateFeatureList } from './PlateFeatureList';

const jump = vi.hoisted(() => vi.fn<typeof Dispatcher.jumpToHelpTarget>());
vi.mock('@/shared/help/helpJumpDispatcher', async (original) => ({
  ...(await original<typeof Dispatcher>()),
  jumpToHelpTarget: jump,
}));

const PLAIN: Partial<StoredBaseplateParams> = {
  ...{
    syncWithLayout: false,
    baseplateWidth: gridUnits(4),
    baseplateDepth: gridUnits(3),
    magnetHoles: false,
  },
  ...{ paddingLeft: mm(0), paddingRight: mm(0), paddingFront: mm(0), paddingBack: mm(0) },
};
const setParams = (patch: Partial<StoredBaseplateParams>): void =>
  useLayoutStore.setState(({ layout }) => ({
    layout: {
      ...layout,
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...PLAIN, ...patch },
    },
  }));
const params = () => useLayoutStore.getState().layout.baseplateParams;
const page = useBaseplatePageStore.getState;
const jumpedTo = () => jump.mock.lastCall?.[0].controlId;

const onEndTool = vi.fn();
const onLeave = vi.fn();
type Props = Parameters<typeof PlateFeatureList>[0];
function List(over: Partial<Props>) {
  const shown = useShownPlateParams();
  return (
    <PlateFeatureList
      params={shown}
      lightsParts
      measuring={false}
      {...{ onEndTool, onLeave }}
      {...over}
    />
  );
}
const show = (over: Partial<Props> = {}) => render(<List {...over} />);

const section = (name: string) => within(screen.getByRole('region', { name }));
const names = (list: string): string[] =>
  section(list)
    .getAllByRole('button')
    .map((el) => el.getAttribute('aria-label') ?? el.textContent);
const row = (name: string | RegExp) => section('On').getByRole('button', { name });
const add = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Add ${name}` }));

/** Prints in the pieces A1 and B1. */
function split(patch: Partial<StoredBaseplateParams> = {}): void {
  setParams({ baseplateWidth: gridUnits(10), ...patch });
  const { result } = renderHook(useShownPlateParams);
  page().setTiling(computeBaseplateTiling(result.current, 256));
}

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  setParams({});
  vi.clearAllMocks();
});

it('lists what the plate has, and offers the rest', () => {
  setParams({ paddingLeft: mm(8), magnetHoles: true });
  show();
  expect(names('On')).toEqual(['Grid', 'Padding', 'Magnet holes']);
  expect(names('Off')).toEqual([
    ...['Add Eco plate', 'Add Solid floor', 'Add Screw down', 'Add Underside magnets'],
    'Add Vertical stack',
  ]);
});

describe('a row with a part on the plate', () => {
  it('selects the part, lights it under the mouse, and lets go on a second press', () => {
    show();
    fireEvent.pointerEnter(row('Grid'));
    expect(hoveredPart(page())).toBe('grid');
    fireEvent.pointerLeave(row('Grid'));
    expect(hoveredPart(page())).toBeNull();
    fireEvent.click(row('Grid'));
    expect(selectedPart(page())).toBe('grid');
    expect(row('Grid')).toHaveAttribute('aria-pressed', 'true');
    expect([onEndTool, onLeave].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    fireEvent.click(row('Grid'));
    expect(selectedPart(page())).toBeNull();
  });

  it('takes the clicks back from Measure, also for a part that was selected before', () => {
    page().setSelectedPart('grid');
    show({ measuring: true });
    expect(row('Grid')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(row('Grid'));
    expect(onEndTool).toHaveBeenCalledOnce();
    expect(selectedPart(page())).toBe('grid');
  });

  it('opens where there are several, each by its name', () => {
    split({ paddingLeft: mm(8), paddingBack: mm(4) });
    show();
    expect(names('On')).toEqual(['Pieces2', 'Padding2']);
    fireEvent.click(row(/^Pieces/));
    fireEvent.click(row('Piece B1'));
    expect(page().selectedPieceLabel).toBe('B1');
    fireEvent.click(row(/^Padding/));
    fireEvent.click(row('Back padding'));
    expect(selectedPart(page())).toBe('padding:back');
  });

  it('leads to the settings while the plate can light up none', () => {
    setParams({ syncWithLayout: true, stackPrint: DEFAULT_STACK_PRINT });
    show({ lightsParts: false });
    fireEvent.click(row('Grid'));
    expect(jump).toHaveBeenLastCalledWith(
      { surface: 'baseplate', controlId: 'bp-sync' },
      { focus: true, opensFolds: false }
    );
    expect(selectedPart(page())).toBeNull();
  });
});

describe('Add', () => {
  it.each([
    ['Eco plate', 'bp-eco-plate', { ecoPlate: true }],
    ['Magnet holes', 'bp-magnet-holes', { magnetHoles: true }],
    ['Solid floor', 'bp-solid-floor', { solidFloor: true }],
    ['Screw down', 'bp-screws', { screwHoles: { enabled: true, headStyle: 'countersink' } }],
    ['Underside magnets', 'bp-mount-magnets', { mountMagnets: { enabled: true } }],
    ['Vertical stack', 'bp-stack', { stackPrint: DEFAULT_STACK_PRINT }],
  ])('turns on %s, shows its settings, and can be undone', (name, controlId, change) => {
    show();
    const before = params();
    add(name);
    expect(params()).toMatchObject(change);
    expect(jump).toHaveBeenLastCalledWith(
      { surface: 'baseplate', controlId },
      { focus: false, opensFolds: false }
    );
    expect(row(name)).toHaveFocus();
    const [toast] = useToastStore.getState().toasts;
    expect(toast.message).toBe(`Added: ${name}`);
    toast.action?.onClick();
    expect(params()).toEqual(before);
  });

  it('keeps the sizes that a feature had when it was last on', () => {
    const screwHoles = { enabled: false, diameter: mm(4), headStyle: 'counterbore' } as const;
    setParams({ screwHoles });
    show();
    add('Screw down');
    expect(params()?.screwHoles).toEqual({ ...screwHoles, enabled: true });
  });

  it('takes the offer to undo back once something else has changed', () => {
    show();
    add('Solid floor');
    expect(useToastStore.getState().toasts).toHaveLength(1);
    updateBaseplateParams({ ecoPlate: true });
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});

it('has connectors only on a plate in pieces', () => {
  const { unmount } = show();
  expect(names('Off')).not.toContain('Add Connectors');
  unmount();
  split({ connectorNubs: false });
  show();
  add('Connectors');
  expect(params()?.connectorNubs).toBe(true);
  expect(jumpedTo()).toBe('bp-connectors');
});

describe('connectors on a plate in one piece', () => {
  const slotted: Partial<StoredBaseplateParams> = {
    connectorNubs: true,
    connectorStyle: 'dovetailKey',
    connectorSlotsAllEdges: true,
  };

  it('are on while its outer edges take slots', () => {
    setParams(slotted);
    show();
    expect(names('On')).toEqual(['Grid', 'Connectors']);
  });

  const sides = { paddingLeft: mm(12), paddingRight: mm(12) };
  const margins = { ...sides, paddingFront: mm(12), paddingBack: mm(12) };

  it.each<[string, Partial<StoredBaseplateParams>]>([
    ['one side has no margin', { ...margins, paddingBack: mm(0) }],
    ['the margins print as strips of their own', { ...margins, detachMargins: true }],
    ['only two sides are long enough', { baseplateWidth: gridUnits(1) }],
  ])('are on while %s', (_, patch) => {
    setParams({ ...slotted, ...patch });
    show();
    expect(names('On')).toContain('Connectors');
  });

  it('are on in a STEP export of a clip plate that has a stack', () => {
    setParams({ ...slotted, connectorStyle: 'snapClip', stackPrint: DEFAULT_STACK_PRINT });
    page().setExportFileNameConfig({ ...page().exportFileNameConfig, format: 'step' });
    show();
    expect(names('On')).toContain('Connectors');
  });

  it('are not listed while the plate is too thin for the clip', () => {
    useLayoutStore.setState(({ layout }) => ({ layout: { ...layout, lowProfileBase: true } }));
    setParams({ ...slotted, connectorStyle: 'snapClip' });
    show();
    expect(screen.queryByRole('button', { name: /Connectors/ })).toBeNull();
  });

  it.each<[string, Partial<StoredBaseplateParams>]>([
    ['every side has a margin', margins],
    ['the bare sides are one cell long', { baseplateWidth: gridUnits(1), ...sides }],
    ['the outer slots are off', { connectorSlotsAllEdges: undefined }],
    ['the style cuts no outer slots', { connectorStyle: 'puzzle' }],
    ['a large corner radius shapes the plate', { cornerRadius: mm(60) }],
    ['a stack drops the clip', { connectorStyle: 'snapClip', stackPrint: DEFAULT_STACK_PRINT }],
  ])('are not listed while %s', (_, patch) => {
    setParams({ ...slotted, ...patch });
    show();
    expect(screen.queryByRole('button', { name: /Connectors/ })).toBeNull();
  });
});

it('leaves out what a stack takes no notice of', () => {
  split({
    stackPrint: DEFAULT_STACK_PRINT,
    magnetHoles: true,
    ecoPlate: true,
    connectorNubs: true,
  });
  const { unmount } = show({ lightsParts: false });
  expect(names('On')).toEqual(['Pieces', 'Connectors', 'Vertical stack']);
  expect(screen.queryByRole('region', { name: 'Off' })).toBeNull();
  unmount();
  setParams({ connectorNubs: true, connectorStyle: 'snapClip', stackPrint: DEFAULT_STACK_PRINT });
  show({ lightsParts: false });
  expect(names('Off')).toEqual(['Add Connectors']);
});

it('has what a stack leaves out where the plate exports as STEP, which never stacks', () => {
  split({
    ...{ stackPrint: DEFAULT_STACK_PRINT, magnetHoles: true },
    ...{ connectorNubs: true, connectorStyle: 'snapClip' },
  });
  page().setExportFileNameConfig({ ...page().exportFileNameConfig, format: 'step' });
  show({ lightsParts: false });
  expect(names('On')).toEqual(['Pieces', 'Connectors', 'Magnet holes', 'Vertical stack']);
});
