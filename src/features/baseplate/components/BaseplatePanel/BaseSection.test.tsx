import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { shownOffSettings, type OffSetting } from '@/shared/help/shownOffSettings';
import { gridUnits, mm } from '@gridfinity/branded-types';
import { BaseSection } from './BaseSection';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { BaseplatePiece, BaseplateTiling } from '../../types/tiling';
import type { ScrewHeadStyle, StoredBaseplateParams } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { resetAllStores } from '@/test/testUtils';
import { saveMagnetClearance } from '@/shared/utils/magnetClearanceMemory';
import { updateBaseplateParam } from './panelState';

/** Minimal exterior-front/back, join-shared-edge piece for a 2-col split row. */
function makePiece(
  overrides: Partial<BaseplatePiece> &
    Pick<
      BaseplatePiece,
      'label' | 'col' | 'row' | 'widthUnits' | 'depthUnits' | 'gridOffsetX' | 'gridOffsetY'
    >
): BaseplatePiece {
  return {
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'none',
    fractionalEdgeY: 'none',
    edges: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'exterior' },
    placementRotationDeg: 0,
    ...overrides,
  };
}

vi.mock('@/i18n', async () => {
  const echo = await import('@/test/mocks/i18nEcho');
  return {
    ...echo,
    useTranslation: () => {
      const t = echo.useTranslation();
      return (key: string, params?: Record<string, unknown>): string =>
        key === 'baseplate.connectors.marginNoSlots'
          ? `${key} ${String(params?.sides)}`
          : t(key, params);
    },
  };
});

describe('BaseSection', () => {
  beforeEach(() => {
    resetAllStores();
    // The baseplate page store is outside resetAllStores, so a tiling set by one
    // test would otherwise leak into the next and un-hide the connector picker.
    useBaseplatePageStore.getState().setTiling(null);
    useBaseplatePageStore
      .getState()
      .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'stl' });
  });

  it('renders magnet, solid floor, and corner radius controls when not stacking', () => {
    render(<BaseSection />);
    expect(screen.getByText('baseplate.magnetHoles')).toBeInTheDocument();
    expect(screen.getByText('baseplate.solidFloor')).toBeInTheDocument();
    expect(screen.getByText('baseplate.ecoPlate')).toBeInTheDocument();
    expect(screen.getByText('baseplate.cornerRadius')).toBeInTheDocument();
  });

  it('shows the corner-radius control while stacking, since a radius shapes the tiles (#3113)', () => {
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
    });
    render(<BaseSection />);
    expect(screen.getByText('baseplate.cornerRadius')).toBeInTheDocument();
    // Magnets are still stripped (and hidden) while stacking.
    expect(screen.queryByText('baseplate.magnetHoles')).not.toBeInTheDocument();
    expect(screen.queryByText('baseplate.ecoPlate')).not.toBeInTheDocument();
  });

  it('toggling magnet holes writes through to the layout store', () => {
    render(<BaseSection />);
    const before =
      useLayoutStore.getState().layout.baseplateParams?.magnetHoles ??
      DEFAULT_BASEPLATE_PARAMS.magnetHoles;
    fireEvent.click(screen.getByRole('switch', { name: 'baseplate.magnetHoles' }));
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(!before);
  });

  it('stores eco plate as present-or-absent, never false', () => {
    render(<BaseSection />);
    const toggle = screen.getByRole('switch', { name: 'baseplate.ecoPlate' });
    fireEvent.click(toggle);
    expect(useLayoutStore.getState().layout.baseplateParams?.ecoPlate).toBe(true);
    fireEvent.click(toggle);
    expect(useLayoutStore.getState().layout.baseplateParams?.ecoPlate).toBeUndefined();
  });

  describe('connectors of a plate in one piece', () => {
    const onePiece = (patch: Partial<StoredBaseplateParams> = {}): void => {
      const piece = { label: 'A1', col: 0, row: 0, gridOffsetX: 0, gridOffsetY: 0 };
      useBaseplatePageStore.getState().setTiling({
        isSplit: false,
        cols: 1,
        rows: 1,
        pieces: [
          makePiece({
            ...piece,
            widthUnits: 4,
            depthUnits: 4,
            paddingLeft: patch.paddingLeft ?? 0,
            paddingBack: patch.paddingBack ?? 0,
          }),
        ],
        margins: [],
        colSizes: [4],
        rowSizes: [4],
        totalWidthUnits: 4,
        totalDepthUnits: 4,
        stackCount: 1,
        stackSeparatorThickness: 0,
        bedLoads: 1,
        paddingReductionHint: null,
        isCustomSplit: false,
        bedOverages: [],
      });
      useLayoutStore.getState().setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, ...patch });
      render(<BaseSection />);
    };
    const drawShape = (): void => {
      const vertices = [
        { x: 0, y: 0 },
        { x: 168, y: 0 },
        { x: 168, y: 84 },
        { x: 0, y: 168 },
      ];
      useLayoutStore.setState(({ layout }) => ({
        layout: { ...layout, drawer: { ...layout.drawer, outline: { vertices } } },
      }));
    };
    const row = (): HTMLElement =>
      screen.getByRole('switch', { name: 'baseplate.connectors.label' });

    const slotted = {
      connectorNubs: true,
      connectorStyle: 'snapClip',
      connectorSlotsAllEdges: true,
    } as const;
    const marginNote = (): HTMLElement | null =>
      screen.queryByText(/^baseplate\.connectors\.marginNoSlots/);
    const shapeNote = (): HTMLElement | null =>
      screen.queryByText('baseplate.connectors.shapeNoSlots');

    it('offers only the styles that can cut slots into the outer edges', () => {
      onePiece({ connectorNubs: true, connectorStyle: 'dovetailKey' });
      const option = (style: string): HTMLElement =>
        screen.getByRole('radio', { name: `baseplate.connectorStyle.${style}` });
      expect(option('dovetailKey')).toBeEnabled();
      expect(option('snapClip')).toBeEnabled();
      expect(option('dovetail')).toBeDisabled();
      expect(option('puzzle')).toBeDisabled();
      expect(shownOffSettings()('bp-connectors')).toBeNull();
      fireEvent.click(screen.getByRole('switch', { name: 'baseplate.connectorSlotsAllEdges' }));
      expect(useLayoutStore.getState().layout.baseplateParams?.connectorSlotsAllEdges).toBe(true);
    });

    it('names the sides whose margin keeps slots out, while the setting is on', () => {
      const margins = { paddingLeft: mm(5), paddingBack: mm(5) };
      onePiece({ ...slotted, ...margins });
      expect(marginNote()).toHaveTextContent(/baseplate\.paddingLeft and baseplate\.paddingBack$/);
      expect(shapeNote()).toBeNull();
      act(() => updateBaseplateParam('connectorSlotsAllEdges', undefined));
      expect(marginNote()).toBeNull();
    });

    it.each(['drawn shape', 'large corner radius'])('says that a %s gets no slots', (cause) => {
      if (cause === 'drawn shape') drawShape();
      onePiece({ ...slotted, ...(cause === 'drawn shape' ? {} : { cornerRadius: mm(60) }) });
      expect(shapeNote()).toBeInTheDocument();
      expect(marginNote()).toBeNull();
      expect(row()).toBeDisabled();
      act(() => updateBaseplateParam('connectorSlotsAllEdges', undefined));
      expect(shapeNote()).toBeNull();
    });

    it('shows one row that is off on a shaped plate, with the reason, and no list of styles', () => {
      drawShape();
      onePiece();
      expect(row()).toBeDisabled();
      expect(row()).not.toBeChecked();
      expect(row()).toHaveAccessibleDescription('baseplate.connectors.onePiece');
      expect(screen.queryByRole('radiogroup')).toBeNull();
      expect(row().closest('[data-help-target="bp-connectors"]')).not.toBeNull();
    });

    it('gives the same reason to the search, until the plate splits or the panel closes', () => {
      const reason = (id = 'bp-connectors'): string | undefined => shownOffSettings()(id)?.reason;
      drawShape();
      onePiece();
      expect(reason()).toBe('baseplate.connectors.onePiece');
      expect(reason('bp-magnets')).toBeUndefined();
      const { tiling, setTiling } = useBaseplatePageStore.getState();
      act(() => setTiling(tiling && { ...tiling, isSplit: true }));
      expect(reason()).toBeUndefined();
      act(() => setTiling(tiling));
      expect(reason()).toBe('baseplate.connectors.onePiece');
      cleanup();
      expect(reason()).toBeUndefined();
    });

    it('tells the search what hides a setting that does not show', () => {
      const { container } = render(<BaseSection />);
      const off = (id: string): OffSetting | null => shownOffSettings()(id);
      const shows = (id: string): boolean =>
        container.querySelector(`[data-help-target="${id}"]`) !== null;
      const byStack = ['bp-magnet-holes', 'bp-solid-floor', 'bp-screws', 'bp-mount-magnets'];
      for (const id of [...byStack, 'bp-eco-plate', 'bp-corner-radius']) {
        expect([shows(id), off(id)], id).toEqual([true, null]);
      }

      const stack = {
        reason: 'help.off.turnOffFirst',
        at: 'bp-stack',
      };
      act(() => updateBaseplateParam('stackPrint', { enabled: true, gapMm: mm(0.2) }));
      for (const id of [...byStack, 'bp-eco-plate']) {
        expect([shows(id), off(id)], id).toEqual([false, stack]);
      }
      expect(off('bp-corner-radius')).toBeNull();

      act(() =>
        updateBaseplateParam('stackPrint', { enabled: true, gapMm: mm(0.2), mixedSizes: true })
      );
      expect([shows('bp-eco-plate'), off('bp-eco-plate')]).toEqual([true, null]);
    });

    it('sends the corner radius of a drawn shape to the switch that ties the plate to it', () => {
      drawShape();
      const { container } = render(<BaseSection />);
      const row = (): Element | null =>
        container.querySelector('[data-help-target="bp-corner-radius"]');
      expect(row()).toBeNull();
      expect(shownOffSettings()('bp-corner-radius')).toEqual({
        reason: 'help.off.turnOffFirst',
        at: 'bp-sync',
      });
      act(() => updateBaseplateParam('syncWithLayout', false));
      expect(row()).not.toBeNull();
      expect(shownOffSettings()('bp-corner-radius')).toBeNull();
    });

    it('keeps the stored style in sight for when the plate splits', () => {
      drawShape();
      onePiece({ connectorNubs: true, connectorStyle: 'puzzle' });
      expect(row()).toBeChecked();
    });

    it('shows the section with only that row on a shaped plate in a stack', () => {
      drawShape();
      onePiece({ stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) } });
      expect(screen.queryByText('baseplate.magnetHoles')).toBeNull();
      expect(row()).toBeDisabled();
    });

    it('waits for the split plan', () => {
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.connectors.label')).toBeNull();
    });
  });

  describe('all-edge slots (issue #2866)', () => {
    /** Minimal split tiling — enough for the connector picker to render. */
    function splitPlate(connectorStyle: 'dovetailKey' | 'snapClip' | 'puzzle'): void {
      useBaseplatePageStore.getState().setTiling({
        isSplit: true,
        cols: 2,
        rows: 1,
        pieces: [
          makePiece({
            label: 'A1',
            col: 0,
            row: 0,
            widthUnits: 5,
            depthUnits: 4,
            gridOffsetX: 0,
            gridOffsetY: 0,
            edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' },
          }),
          makePiece({
            label: 'B1',
            col: 1,
            row: 0,
            widthUnits: 5,
            depthUnits: 4,
            gridOffsetX: 5,
            gridOffsetY: 0,
            edges: { left: 'join', right: 'exterior', front: 'exterior', back: 'exterior' },
          }),
        ],
        margins: [],
        colSizes: [5, 5],
        rowSizes: [4],
        totalWidthUnits: 10,
        totalDepthUnits: 4,
        stackCount: 1,
        stackSeparatorThickness: 0,
        bedLoads: 1,
        paddingReductionHint: null,
        isCustomSplit: false,
        bedOverages: [],
      });
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        connectorNubs: true,
        connectorStyle,
      });
    }

    it('offers the option for a both-female style', () => {
      splitPlate('dovetailKey');
      render(<BaseSection />);
      expect(screen.getByText('baseplate.connectorSlotsAllEdges')).toBeInTheDocument();
    });

    it('hides the option for an integral style', () => {
      // A tongue on an exterior edge would protrude past the drawer-facing wall.
      splitPlate('puzzle');
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.connectorSlotsAllEdges')).not.toBeInTheDocument();
    });

    it('warns that a STEP export of a stacked low-profile plate is too thin for the clip', () => {
      splitPlate('snapClip');
      useLayoutStore.setState((s) => ({ layout: { ...s.layout, lowProfileBase: true } }));
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        connectorNubs: true,
        connectorStyle: 'snapClip',
        stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
      });
      useBaseplatePageStore
        .getState()
        .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'step' });
      render(<BaseSection />);
      const warning = screen
        .queryAllByText('baseplate.connectors.snapClipTooThin')
        .find((el) => el.classList.contains('text-warning'));
      expect(warning).toBeDefined();
    });

    it('writes the flag through to the layout store', () => {
      splitPlate('snapClip');
      render(<BaseSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'baseplate.connectorSlotsAllEdges' }));
      expect(useLayoutStore.getState().layout.baseplateParams?.connectorSlotsAllEdges).toBe(true);
    });
  });

  describe('connectors on a short seam (issue #5476)', () => {
    function rowOfTwo(
      depthUnits: number,
      connector: Partial<StoredBaseplateParams>,
      margins: BaseplateTiling['margins'] = []
    ): void {
      useBaseplatePageStore.getState().setTiling({
        isSplit: true,
        cols: 2,
        rows: 1,
        pieces: [
          makePiece({
            label: 'A1',
            col: 0,
            row: 0,
            widthUnits: 5,
            depthUnits,
            gridOffsetX: 0,
            gridOffsetY: 0,
            edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' },
          }),
          makePiece({
            label: 'B1',
            col: 1,
            row: 0,
            widthUnits: 5,
            depthUnits,
            gridOffsetX: 5,
            gridOffsetY: 0,
            edges: { left: 'join', right: 'exterior', front: 'exterior', back: 'exterior' },
          }),
        ],
        margins,
        colSizes: [5, 5],
        rowSizes: [depthUnits],
        totalWidthUnits: 10,
        totalDepthUnits: depthUnits,
        stackCount: 1,
        stackSeparatorThickness: 0,
        bedLoads: 1,
        paddingReductionHint: null,
        isCustomSplit: false,
        bedOverages: [],
      });
      useLayoutStore.getState().setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, ...connector });
    }

    const option = (style: string): HTMLElement =>
      screen.getByRole('radio', { name: `baseplate.connectorStyle.${style}` });
    const warning = (): HTMLElement | undefined =>
      screen
        .queryAllByText('baseplate.connectors.noRoom')
        .find((el) => el.classList.contains('text-warning'));

    it('turns off the key and the clip when every seam is one cell long', () => {
      rowOfTwo(1, { connectorNubs: true });
      render(<BaseSection />);
      expect(option('dovetailKey')).toBeDisabled();
      expect(option('snapClip')).toBeDisabled();
      expect(option('dovetail')).toBeEnabled();
      expect(option('puzzle')).toBeEnabled();
      // Dovetail is chosen, and it fits: no warning.
      expect(warning()).toBeUndefined();
    });

    it('warns when a key is still chosen on seams one cell long', () => {
      rowOfTwo(1, { connectorNubs: true, connectorStyle: 'dovetailKey' });
      render(<BaseSection />);
      expect(warning()).toBeDefined();
    });

    it('keeps the key when a detached rail runs along a longer seam', () => {
      // A front rail along A1's five cells: its seam has four key sites.
      const rail = {
        id: 'margin-front-A',
        side: 'front',
        role: 'long',
        col: 0,
        row: 0,
        lengthMm: 210,
        bandThicknessMm: 10,
        ownedCorners: [],
        worldOffsetMm: { x: -105, y: -26 },
        seamConnector: { cellUnits: 5, centerOffsetMm: 0, fractionalEdge: 'end' },
        overTile: false,
        overTileHalfGrid: false,
        overTileHalfGridSolidLeftover: false,
      } as const;
      rowOfTwo(
        1,
        {
          connectorNubs: true,
          connectorStyle: 'dovetailKey',
          detachMargins: true,
          detachMarginConnector: true,
        },
        [rail]
      );
      render(<BaseSection />);
      expect(option('dovetailKey')).toBeEnabled();
      expect(option('snapClip')).toBeDisabled();
      // The split seams still get no key, so the warning stays.
      expect(warning()).toBeDefined();
    });

    it('warns, and keeps the key, when only some seams are one cell long', () => {
      // Rows of 3 and 1: the front row's side seam is one cell long, and the
      // back row's side seam and the seams between the rows are longer.
      const piece = (label: string, col: number, row: number): BaseplatePiece =>
        makePiece({
          label,
          col,
          row,
          widthUnits: 5,
          depthUnits: row === 0 ? 1 : 3,
          gridOffsetX: col * 5,
          gridOffsetY: row === 0 ? 0 : 1,
          edges: {
            left: col === 0 ? 'exterior' : 'join',
            right: col === 0 ? 'join' : 'exterior',
            front: row === 0 ? 'exterior' : 'join',
            back: row === 0 ? 'join' : 'exterior',
          },
        });
      useBaseplatePageStore.getState().setTiling({
        isSplit: true,
        cols: 2,
        rows: 2,
        pieces: [piece('A1', 0, 0), piece('B1', 1, 0), piece('A2', 0, 1), piece('B2', 1, 1)],
        margins: [],
        colSizes: [5, 5],
        rowSizes: [1, 3],
        totalWidthUnits: 10,
        totalDepthUnits: 4,
        stackCount: 1,
        stackSeparatorThickness: 0,
        bedLoads: 1,
        paddingReductionHint: null,
        isCustomSplit: true,
        bedOverages: [],
      });
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
      });
      render(<BaseSection />);
      expect(option('dovetailKey')).toBeEnabled();
      expect(warning()).toBeDefined();
    });

    it('offers the key when a seam is long enough', () => {
      rowOfTwo(4, { connectorNubs: true, connectorStyle: 'dovetailKey' });
      render(<BaseSection />);
      expect(option('dovetailKey')).toBeEnabled();
      expect(screen.queryByText('baseplate.connectors.noRoom')).not.toBeInTheDocument();
    });

    it('stays quiet when no connector is chosen', () => {
      rowOfTwo(1, { connectorNubs: false, connectorStyle: 'dovetailKey' });
      render(<BaseSection />);
      expect(warning()).toBeUndefined();
    });
  });

  describe('mount-down screw holes (issue #3425)', () => {
    function enableScrews(headStyle: ScrewHeadStyle): void {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        screwHoles: { enabled: true, diameter: mm(3.4), headStyle },
      });
    }

    it('offers the toggle', () => {
      render(<BaseSection />);
      expect(screen.getByText('baseplate.screwHoles.label')).toBeInTheDocument();
    });

    it('hides the toggle while stacking, which strips the screws', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
      });
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.screwHoles.label')).not.toBeInTheDocument();
    });

    it('writes the defaults through to the layout store on toggle', () => {
      render(<BaseSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'baseplate.screwHoles.label' }));
      expect(useLayoutStore.getState().layout.baseplateParams?.screwHoles).toEqual({
        enabled: true,
        diameter: 3.4,
        headStyle: 'countersink',
        headDiameter: 6,
      });
    });

    it('leaves a saved config without a head width without one, so it keeps its ø8', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        screwHoles: { enabled: false, diameter: mm(3.4), headStyle: 'countersink' },
      });
      render(<BaseSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'baseplate.screwHoles.label' }));
      expect(useLayoutStore.getState().layout.baseplateParams?.screwHoles).toEqual({
        enabled: true,
        diameter: 3.4,
        headStyle: 'countersink',
      });
    });

    it('resets the head width to the new style default on a style switch', () => {
      enableScrews('countersink');
      render(<BaseSection />);
      // The style control sits behind the collapsed "Customize" disclosure.
      fireEvent.click(
        screen.getByRole('radio', {
          name: 'baseplate.screwHoles.headStyle.counterbore',
          hidden: true,
        })
      );
      expect(useLayoutStore.getState().layout.baseplateParams?.screwHoles?.headDiameter).toBe(5.5);
      fireEvent.click(
        screen.getByRole('radio', {
          name: 'baseplate.screwHoles.headStyle.countersink',
          hidden: true,
        })
      );
      expect(useLayoutStore.getState().layout.baseplateParams?.screwHoles?.headDiameter).toBe(6);
    });

    it('adds the screw summary to the section header beside the magnet one', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        magnetHoles: true,
        screwHoles: { enabled: true, diameter: mm(3.4), headStyle: 'countersink' },
      });
      render(<BaseSection />);
      expect(
        screen.getByText(/common\.magnetFit\.summary · baseplate\.screwHoles\.summary/)
      ).toBeInTheDocument();
    });

    it('writes the inner cell corner through to the layout store', () => {
      enableScrews('countersink');
      render(<BaseSection />);
      fireEvent.click(
        screen.getByRole('radio', { name: 'baseplate.screwHoles.cellCorner.inner', hidden: true })
      );
      expect(useLayoutStore.getState().layout.baseplateParams?.screwHoles?.cellCorner).toBe(
        'inner'
      );
      expect(screen.getByText('baseplate.screwHoles.edgeInset.label')).toBeInTheDocument();
    });

    it('shows the counterbore depth only for a counterbore head', () => {
      enableScrews('counterbore');
      render(<BaseSection />);
      expect(screen.getByText('baseplate.screwHoles.counterboreDepth.label')).toBeInTheDocument();
    });

    it('hides the counterbore depth for a countersink head, whose depth is derived', () => {
      enableScrews('countersink');
      render(<BaseSection />);
      expect(screen.getByText('baseplate.screwHoles.headDiameter.label')).toBeInTheDocument();
      expect(
        screen.queryByText('baseplate.screwHoles.counterboreDepth.label')
      ).not.toBeInTheDocument();
    });
  });

  describe('mount magnets', () => {
    it('writes the defaults through to the layout store on toggle', () => {
      render(<BaseSection />);
      fireEvent.click(screen.getByRole('switch', { name: 'baseplate.mountMagnets.label' }));
      expect(useLayoutStore.getState().layout.baseplateParams?.mountMagnets).toEqual({
        enabled: true,
        diameter: 6.5,
        depth: 2,
      });
    });

    it('hides the toggle while stacking, which strips the magnets', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
      });
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.mountMagnets.label')).not.toBeInTheDocument();
    });

    it('warns when the hole is too deep for a low-profile plate', () => {
      useLayoutStore.setState((s) => ({ layout: { ...s.layout, lowProfileBase: true } }));
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        mountMagnets: { enabled: true, diameter: mm(6), depth: mm(2.5) },
      });
      render(<BaseSection />);
      expect(screen.getByText('baseplate.mountMagnets.tooDeep')).toBeInTheDocument();
    });

    it('allows the depth that the screw pad of a STEP export holds', () => {
      useLayoutStore.setState((st) => ({
        layout: {
          ...st.layout,
          lowProfileBase: true,
          drawer: { ...st.layout.drawer, width: gridUnits(5), depth: gridUnits(5) },
        },
      }));
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        magnetHoles: false,
        solidFloor: false,
        paddingLeft: mm(0),
        paddingRight: mm(0),
        paddingFront: mm(0),
        paddingBack: mm(0),
        screwHoles: { enabled: true, diameter: mm(3.4), headStyle: 'countersink' },
        mountMagnets: { enabled: true, diameter: mm(6), depth: mm(3) },
        stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
      });
      useBaseplatePageStore
        .getState()
        .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'step' });
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.mountMagnets.tooDeep')).not.toBeInTheDocument();
    });

    it('writes the chamfer through on toggle', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(2.5) },
      });
      render(<BaseSection />);
      fireEvent.click(
        screen.getByRole('switch', { name: 'baseplate.magnetChamfer', hidden: true })
      );
      expect(useLayoutStore.getState().layout.baseplateParams?.mountMagnets?.chamfer).toBe(true);
    });

    it('writes underside crush ribs through on toggle', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(2.5) },
      });
      render(<BaseSection />);
      fireEvent.click(
        screen.getByRole('switch', { name: 'baseplate.mountMagnets.crushRibs', hidden: true })
      );
      expect(useLayoutStore.getState().layout.baseplateParams?.mountMagnets?.crushRibs).toBe(true);
    });

    it('stores the hole for an underside magnet and its clearance', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        mountMagnets: { enabled: true, diameter: mm(6), depth: mm(2) },
      });
      render(<BaseSection />);
      const slide = (name: string): boolean =>
        fireEvent.keyDown(screen.getByRole('slider', { name, hidden: true }), {
          key: 'ArrowRight',
        });
      slide('common.magnetFit.clearance');
      slide('baseplate.mountMagnets.diameter.label');
      expect(useLayoutStore.getState().layout.baseplateParams?.mountMagnets).toMatchObject({
        diameter: 6.1,
        clearance: 0.05,
      });
    });

    it('does not warn for the ø6.5 × 2.5mm cap on a standard plate', () => {
      useLayoutStore.getState().setBaseplateParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(2.5) },
      });
      render(<BaseSection />);
      expect(screen.queryByText('baseplate.mountMagnets.tooDeep')).not.toBeInTheDocument();
    });
  });

  it('renders nothing when stacking + unsplit + a drawn shape hides even the radius control', () => {
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
    });
    // A drawn outline makes the plate shaped, so the corner-radius control hides
    // too (the shape carries its own corners) — leaving the section empty.
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: {
          ...s.layout.drawer,
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 100, y: 0 },
              { x: 100, y: 80 },
              { x: 0, y: 80 },
            ],
          },
        },
      },
    }));
    const { container } = render(<BaseSection />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('BaseSection magnet press-fit options', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().setTiling(null);
    useLayoutStore
      .getState()
      .setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
  });

  it('stores crush ribs as present-or-absent, never false', () => {
    render(<BaseSection />);
    fireEvent.click(screen.getByRole('button', { name: 'common.customize' }));
    const ribs = screen.getByRole('switch', { name: 'baseplate.magnetCrushRibs' });
    fireEvent.click(ribs);
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetCrushRibs).toBe(true);
    fireEvent.click(ribs);
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetCrushRibs).toBeUndefined();
  });

  it('disables the chamfer on a lightweight plate and says why', () => {
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      magnetHoles: true,
      lightweight: true,
    });
    render(<BaseSection />);
    fireEvent.click(screen.getByRole('button', { name: 'common.customize' }));
    expect(screen.getByRole('switch', { name: 'baseplate.magnetChamfer' })).toBeDisabled();
    expect(screen.getByText('baseplate.magnetChamferLightweight')).toBeInTheDocument();
  });

  it('adds the clearance to a typed magnet size', () => {
    render(<BaseSection />);
    fireEvent.click(
      screen.getByRole('button', { name: 'baseplate.magnetDiameter: 6 mm', hidden: true })
    );
    const input = screen.getByRole('textbox', { name: 'baseplate.magnetDiameter', hidden: true });
    fireEvent.change(input, { target: { value: '6.35' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
      magnetDiameter: 6.85,
      magnetClearance: 0.5,
    });
  });

  it('starts the first plate of a layout from the remembered clearance', () => {
    saveMagnetClearance(0.2);
    updateBaseplateParam('magnetHoles', true);
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetDiameter).toBe(6.5);
    resetAllStores();
    updateBaseplateParam('magnetHoles', true);
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetDiameter).toBe(6.2);
    localStorage.clear();
  });

  it('disables the chamfer on a hole no deeper than the lead-in and says why', () => {
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      magnetHoles: true,
      solidFloor: true,
      magnetDepth: mm(0.5),
    });
    render(<BaseSection />);
    fireEvent.click(screen.getByRole('button', { name: 'common.customize' }));
    expect(screen.getByRole('switch', { name: 'baseplate.magnetChamfer' })).toBeDisabled();
    expect(screen.getByText('baseplate.magnetChamferShallow')).toBeInTheDocument();
  });
});
