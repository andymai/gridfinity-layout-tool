import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { connectSelectionPruning, eventBus } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSelectionStore } from '@/core/store/selection';
import { useLayoutStore } from '@/core/store/layout';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Drawer, DrawerOutline, Layout, StoredBaseplateParams } from '@/core/types';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { isPreviewShowing, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { CenterGrid } from './CenterGrid';
import { updateBaseplateParams } from './panelState';

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, params?: Record<string, unknown>): string =>
      params ? `${key} ${JSON.stringify(params)}` : key,
  getStaticTranslation: (key: string): string => key,
}));

const OUTLINE: DrawerOutline = {
  vertices: [
    { x: mm(0), y: mm(0) },
    { x: mm(420), y: mm(0) },
    { x: mm(420), y: mm(200) },
    { x: mm(200), y: mm(336) },
    { x: mm(0), y: mm(336) },
  ],
};

function seed(
  drawer: Partial<Drawer>,
  params: Partial<StoredBaseplateParams> = {},
  bins: Bin[] = []
): void {
  useLayoutStore.setState((state) => ({
    layout: {
      ...state.layout,
      drawer: {
        ...state.layout.drawer,
        width: gridUnits(10),
        depth: gridUnits(8),
        ...drawer,
      },
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
      bins,
    },
  }));
}

function Host() {
  const params = useLayoutStore((s) => s.layout.baseplateParams) ?? DEFAULT_BASEPLATE_PARAMS;
  return <CenterGrid baseplateParams={params} />;
}

const layoutNow = () => useLayoutStore.getState().layout;
const patch = ({
  drawer,
  ...rest
}: Partial<Omit<Layout, 'drawer'>> & { drawer?: Partial<Drawer> }) =>
  useLayoutStore.setState(({ layout }) => ({
    layout: { ...layout, ...rest, ...(drawer ? { drawer: { ...layout.drawer, ...drawer } } : {}) },
  }));
const steps = () => useHistoryStore.getState().past.length;
const center = () => fireEvent.click(screen.getByRole('button', { name: 'baseplate.centerGrid' }));
const wholeCells = () => screen.queryByRole('button', { name: 'baseplate.centerGrid.wholeCells' });
const bin = (label: string, x: number, width = 1): Bin =>
  createTestBin({
    id: binId(`bin-${label}-${x}`),
    label,
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(width),
    depth: gridUnits(1),
    layerId: layoutNow().layers[0].id,
  });

describe('CenterGrid', () => {
  beforeEach(() => {
    resetAllStores();
    useHistoryStore.getState().clear();
  });

  it('evens the margins in one undo step and says what they are now', () => {
    seed({}, { paddingLeft: mm(12), paddingRight: mm(4) });
    render(<Host />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    center();
    expect(layoutNow().baseplateParams).toMatchObject({
      paddingLeft: 8,
      paddingRight: 8,
      paddingAnchor: 'c',
    });
    expect(steps()).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent('"x":"8","y":"0"');
    expect(wholeCells()).toBeNull();
  });

  it('makes no undo step when the grid is centered already', () => {
    seed({}, { paddingLeft: mm(5), paddingRight: mm(5) });
    render(<Host />);
    center();
    expect(steps()).toBe(0);
    expect(screen.getByRole('status')).toHaveTextContent('baseplate.centerGrid.margins');
  });

  it('offers whole cells only after the button was used', () => {
    seed({ width: gridUnits(10.5) });
    render(<Host />);
    expect(wholeCells()).toBeNull();
    center();
    expect(wholeCells()).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('"width":10,"depth":8,"x":"10.5","y":"0"');
  });

  it('names the bins that whole cells send to the stash, then sends them in one undo step', () => {
    seed({ width: gridUnits(10.5) }, {}, [
      bin('Screws', 9.5),
      bin('', 8, 1.5),
      { ...bin('Pens', 9.5, 1), y: gridUnits(3) },
    ]);
    render(<Host />);
    center();
    expect(screen.getByRole('status')).toHaveTextContent('"count":2,"names":"Screws, Pens"');
    const before = steps();
    act(() => wholeCells()?.click());
    expect(steps()).toBe(before + 1);
    expect(layoutNow().drawer.width).toBe(10);
    expect(layoutNow().baseplateParams).toMatchObject({ paddingLeft: 10.5, paddingRight: 10.5 });
    const stashed = layoutNow().bins.filter((b) => b.layerId === STAGING_ID);
    expect(stashed.map((b) => b.label)).toEqual(['Screws', 'Pens']);
    expect(wholeCells()).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('"x":"10.5","y":"0"');
  });

  it('names a bin with no label by its size', () => {
    seed({ width: gridUnits(10.5) }, {}, [bin('', 9.5)]);
    render(<Host />);
    center();
    expect(screen.getByRole('status')).toHaveTextContent('"names":"1 × 1"');
  });

  it('moves the bins with the cells when the half cell is on the left', () => {
    seed({ width: gridUnits(10.5), fractionalEdgeX: 'start' }, {}, [bin('Near', 0.5)]);
    render(<Host />);
    center();
    act(() => wholeCells()?.click());
    expect(layoutNow().bins[0]).toMatchObject({ x: 0, layerId: layoutNow().layers[0].id });
  });

  it('trims a bin that fills the old margin to the new one, in the same undo step', () => {
    const filled = { enabled: true, left: 20, right: 0, front: 0, back: 0 };
    seed({}, { paddingLeft: mm(20), paddingRight: mm(0) }, [
      { ...bin('Edge', 0), overhang: filled, printed: true },
    ]);
    render(<Host />);
    const before = steps();

    center();

    expect(layoutNow().baseplateParams?.paddingLeft).toBe(10);
    expect(layoutNow().bins[0].overhang).toEqual({ ...filled, left: 10 });
    expect(layoutNow().bins[0].printed).toBeUndefined();
    expect(steps()).toBe(before + 1);
    act(() => useHistoryStore.getState().undo());
    expect(layoutNow().bins[0].overhang).toEqual(filled);
    expect(layoutNow().baseplateParams?.paddingLeft).toBe(20);
  });

  it('clears an overhang that keeps no side on the centered plate', () => {
    seed({}, { paddingFront: mm(20) }, [
      { ...bin('Edge', 0), overhang: { enabled: true, left: 5, right: 0, front: 0, back: 0 } },
    ]);
    render(<Host />);
    center();
    expect(layoutNow().baseplateParams).toMatchObject({ paddingFront: 10, paddingBack: 10 });
    expect(layoutNow().bins[0].overhang).toBeUndefined();
  });

  it('trims a bin that whole cells move to the edge', () => {
    seed({ width: gridUnits(4.5), fractionalEdgeX: 'start' }, {}, [
      { ...bin('Edge', 0.5), overhang: { enabled: true, left: 21, right: 0, front: 0, back: 0 } },
    ]);
    render(<Host />);

    center();
    fireEvent.click(wholeCells() ?? document.body);

    const [edge] = layoutNow().bins;
    expect(edge.x).toBe(0);
    expect(edge.overhang?.left).toBe(layoutNow().baseplateParams?.paddingLeft);
  });

  it('clears the printed mark of a bin that whole cells bring to the margin', () => {
    seed({ width: gridUnits(9.5) }, { paddingLeft: mm(4), paddingRight: mm(4) }, [
      { ...bin('Pens', 8), printed: true, extendToMargin: true },
      { ...bin('Tape', 4), printed: true, extendToMargin: true },
    ]);
    render(<Host />);
    center();
    expect(layoutNow().bins.map((one) => one.printed)).toEqual([true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'baseplate.centerGrid.wholeCells' }));
    expect(layoutNow().drawer.width).toBe(9);
    expect(layoutNow().bins.map((one) => one.printed)).toEqual([undefined, true]);
  });

  describe('with a bin that its overhang keeps upright', () => {
    // It leans past the drawer edge as soon as the last side of the overhang goes.
    const held = (label: string, x: number): Bin => ({
      ...bin(label, x),
      height: heightUnits(6),
      slant: { angleDeg: 45, side: 'left', endSupport: true },
      overhang: { enabled: true, left: 21, right: 0, front: 0, back: 0 },
    });
    const stashedNow = () => layoutNow().bins.filter((b) => b.layerId === STAGING_ID).length;

    it('names it before whole cells stash it, when they leave no margin', () => {
      const measuredMm = { width: mm(168), depth: mm(336) };
      seed({ width: gridUnits(4.5), fractionalEdgeX: 'start', measuredMm }, {}, [
        held('Knife', 0.5),
      ]);
      render(<Host />);
      center();
      expect(stashedNow()).toBe(0);
      expect(screen.getByRole('status')).toHaveTextContent('"count":1,"names":"Knife"');
      act(() => wholeCells()?.click());
      expect(layoutNow().baseplateParams?.paddingLeft).toBe(0);
      expect(stashedNow()).toBe(1);
    });

    it('names it when the button itself stashes it', () => {
      seed({}, { paddingFront: mm(20) }, [held('Knife', 0)]);
      render(<Host />);
      center();
      expect(stashedNow()).toBe(1);
      expect(screen.getByRole('status')).toHaveTextContent('"count":1,"names":"Knife"');
    });
  });

  it('stashes a bin that only the margin kept upright, when centering takes the margin', () => {
    const knife: Bin = {
      ...bin('Knife', 0),
      height: heightUnits(6),
      extendToMargin: true,
      slant: { angleDeg: 45, side: 'left', endSupport: true },
    };
    seed({ measuredMm: { width: mm(420), depth: mm(336) } }, { paddingLeft: mm(20) }, [knife]);
    render(<Host />);
    const before = steps();
    center();
    expect(layoutNow().baseplateParams?.paddingLeft).toBe(0);
    expect(layoutNow().bins[0].layerId).toBe(STAGING_ID);
    expect(screen.getByRole('status')).toHaveTextContent('"count":1,"names":"Knife"');
    expect(steps()).toBe(before + 1);
  });

  it('takes a bin that it stashes out of the selection, as a resize does', () => {
    const disconnect = connectSelectionPruning(eventBus);
    const knife: Bin = {
      ...bin('Knife', 0),
      height: heightUnits(6),
      extendToMargin: true,
      slant: { angleDeg: 45, side: 'left', endSupport: true },
    };
    const other = bin('Tape', 4);
    seed({ measuredMm: { width: mm(420), depth: mm(336) } }, { paddingLeft: mm(20) }, [
      knife,
      other,
    ]);
    useSelectionStore.getState().setSelectedBins([knife.id, other.id]);
    render(<Host />);
    center();
    disconnect();
    expect(layoutNow().bins[0].layerId).toBe(STAGING_ID);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([other.id]);
  });

  it('ends a preview of proposed settings, also when the grid is centered already', () => {
    seed({}, { paddingLeft: mm(5), paddingRight: mm(5) });
    render(<Host />);
    const before = steps();
    act(() =>
      useBaseplatePageStore
        .getState()
        .setPreview({ ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(9) }, null, null)
    );
    center();
    expect(isPreviewShowing(useBaseplatePageStore.getState())).toBe(false);
    expect(steps()).toBe(before);
  });

  it('resizes only the plate when it does not sync with the layout', () => {
    seed(
      { width: gridUnits(10.5) },
      { syncWithLayout: false, baseplateWidth: gridUnits(6.5), baseplateDepth: gridUnits(4) },
      [bin('Screws', 9.5)]
    );
    render(<Host />);
    center();
    expect(screen.getByRole('status')).not.toHaveTextContent('names');
    act(() => wholeCells()?.click());
    expect(layoutNow().drawer.width).toBe(10.5);
    expect(layoutNow().baseplateParams?.baseplateWidth).toBe(6);
    expect(layoutNow().bins[0].layerId).not.toBe(STAGING_ID);
  });

  it('drops the offer after an edit by hand', () => {
    seed({ width: gridUnits(10.5) });
    render(<Host />);
    center();
    act(() => updateBaseplateParams({ paddingLeft: mm(3) }));
    expect(wholeCells()).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each<[string, () => void]>([
    ['the side of the half cell', () => patch({ drawer: { fractionalEdgeX: 'start' } })],
    ['the grid pitch', () => patch({ gridUnitMm: mm(40) })],
    ['another plate setting', () => updateBaseplateParams({ magnetHoles: true })],
    [
      'the margins and back',
      () => {
        const { paddingLeft } = layoutNow().baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
        updateBaseplateParams({ paddingLeft: mm(3) });
        updateBaseplateParams({ paddingLeft });
      },
    ],
  ])('drops the offer after an edit to %s', (_what, edit) => {
    seed({ width: gridUnits(10.5) });
    render(<Host />);
    center();
    expect(wholeCells()).toBeInTheDocument();
    act(edit);
    expect(wholeCells()).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('keeps the offer, with its bins, after an edit to the bins', () => {
    seed({ width: gridUnits(10.5) });
    render(<Host />);
    center();
    act(() => patch({ bins: [bin('Tape', 9.5)] }));
    expect(wholeCells()).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('"names":"Tape"');
  });

  it('makes no offer when the margins would pass their limit', () => {
    seed({ width: gridUnits(4.5) }, { paddingLeft: mm(100), paddingRight: mm(100) });
    render(<Host />);
    center();
    expect(screen.getByRole('status')).toHaveTextContent('"x":"100"');
    expect(wholeCells()).toBeNull();
  });

  it('shows nothing for a shaped drawer', () => {
    seed({ outline: OUTLINE });
    const { container } = render(<Host />);
    expect(container).toBeEmptyDOMElement();
  });
});
