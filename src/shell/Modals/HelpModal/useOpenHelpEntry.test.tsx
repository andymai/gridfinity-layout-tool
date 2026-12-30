import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMobileStore } from '@/core/store/mobile';
import { useToastStore } from '@/core/store/toast';
import { useViewStore } from '@/core/store/view';
import { ParameterPanel } from '@/features/bin-designer/components/ParameterPanel';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { ControlAvailabilityContext } from '@/features/bin-designer/search/controlAvailability';
import { offSettings } from '@/features/bin-designer/search/offSettings';
import type { BinParams } from '@/features/bin-designer/types';
import type { TFunction } from '@/i18n';
import { showOffSettings, type OffSetting } from '@/shared/help/shownOffSettings';
import type { FeatureHelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { markJumpReady } from '@/shared/help/helpJumpDispatcher';
import { LocalMutationsProvider } from '@/shared/contexts';
import { useTabletPanels } from '@/shared/hooks/useTabletPanels';
import { MobileLayout } from '@/shell/layouts/MobileLayout';
import { Sidebar } from '@/shell/Sidebar';
import { TabletPanelOverlay } from '@/shell/Tablet';
import { resetAllStores } from '@/test/testUtils';
import { getAllHelpEntries } from '@/shell/Modals/HelpModal/helpEntryAggregator';
import { offSettingOf } from './offSettingOf';
import { settingEntries } from './settingEntries';
import { canOpen, useOpenHelpEntry } from './useOpenHelpEntry';

const route = vi.hoisted(() => ({ page: 'layout', designer: vi.fn(), baseplate: vi.fn() }));
vi.mock('./useHelpRoute', () => ({ useHelpRoute: () => route.page }));
vi.mock('@/shared/hooks/useDesignerRouting', () => ({
  useDesignerRouting: () => ({ navigateToDesigner: route.designer, navigateToPlanner: vi.fn() }),
}));
vi.mock('@/shared/hooks/useBaseplateRouting', () => ({
  useBaseplateRouting: () => ({ navigateToBaseplate: route.baseplate }),
}));
vi.mock('@/shell/layouts/ShellGrid', () => ({ ShellGrid: () => null }));
vi.mock('@/features/staging/components/Staging', () => ({ Staging: () => null }));

const entry = (
  controlId: string,
  surface: string,
  routes?: readonly HelpRoute[],
  mark?: string
): FeatureHelpEntry => ({
  id: `entry-${controlId}`,
  kind: 'feature',
  titleKey: controlId,
  descriptionKey: controlId,
  routes,
  target: { surface, controlId, mark },
});
const show = (...targets: string[]): void => {
  for (const target of targets) {
    const row = document.createElement('div');
    row.setAttribute('data-help-target', target);
    row.append(document.createElement('button'));
    document.body.append(row);
  }
};
const pointedAt = (): string[] =>
  [...document.querySelectorAll('.help-target-pulse')].map(
    (row) => row.getAttribute('data-help-target') ?? ''
  );
const open = (target: FeatureHelpEntry): Promise<void> =>
  renderHook(() => useOpenHelpEntry()).result.current(target);

const stops: (() => void)[] = [];
beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  route.page = 'layout';
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
});

describe('useOpenHelpEntry', () => {
  it('opens the Settings window at the section', async () => {
    const heard = vi.fn();
    window.addEventListener('open-settings-modal', heard);
    stops.push(() => window.removeEventListener('open-settings-modal', heard));
    await open(entry('theme', 'settings:appearance'));
    expect((heard.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({
      tab: 'appearance',
      section: 'theme',
    });
  });

  it('goes to another page first, and waits for its panel', async () => {
    const jump = open(entry('bp-size', 'baseplate', ['baseplate']));
    expect(route.baseplate).toHaveBeenCalledOnce();
    show('bp-size');
    await Promise.resolve();
    expect(pointedAt()).toEqual([]);
    stops.push(markJumpReady('baseplate'));
    await jump;
    expect(pointedAt()).toEqual(['bp-size']);
  });

  it('stays on the page that has the setting', async () => {
    route.page = 'designer';
    show('bd-lid');
    await open(entry('bd-lid', 'binDesigner', ['designer']));
    expect(route.designer).not.toHaveBeenCalled();
    expect(pointedAt()).toEqual(['bd-lid']);
  });

  it('goes to what to change first, and says why after a change of page', async () => {
    stops.push(showOffSettings(() => () => ({ reason: 'Turn on Lid first', at: 'bd-lid' })));
    stops.push(markJumpReady('designer'));
    show('bd-lid');
    const lidText = entry('bd-lid-text', 'binDesigner', ['designer']);
    await open(lidText);
    await vi.waitFor(() => expect(pointedAt()).toEqual(['bd-lid']));
    const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);
    expect(toasts()).toEqual(['Turn on Lid first']);

    route.page = 'designer';
    await open(lidText);
    expect(toasts()).toHaveLength(1);
  });

  describe('from another page, to a setting that is off', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      style: 'solid',
      walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: false },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
    };
    const closed: ControlAvailabilityContext = {
      style: 'solid',
      hasText: false,
      splitOptionsShown: false,
      slideTrayEnabled: true,
      lidEnabled: false,
      scanAvailable: true,
      toolSetAvailable: true,
    };
    const facts = { nozzleSizeMm: 0.4, shapeEditorOpen: false, halfGridMode: false };
    const t: TFunction = (key, vars) => `${key} ${Object.values(vars ?? {}).join()}`;
    const entries = settingEntries({
      page: 'layout',
      locale: 'en',
      askAi: true,
      askAiSetting: true,
      slideTray: true,
      desktop: true,
    }).filter((it): it is FeatureHelpEntry => it.kind === 'feature');
    const find = (id: string): FeatureHelpEntry => {
      const found = entries.find((it) => it.id === id);
      if (!found) throw new Error(`no entry ${id}`);
      return found;
    };
    const readWith = (style: BinParams['style']): ((id: string) => OffSetting | null) =>
      offSettings({ ...params, style }, { ...closed, style }, facts, t);

    it.each([
      ['solid', 'opt-exact-sizes', 'bd-interior'],
      ['solid', 'opt-label-support', 'bd-interior'],
      ['standard', 'opt-label-support', 'bd-label-tabs'],
      ['standard', 'opt-label-mode', 'bd-label-tabs'],
      ['standard', 'opt-label-edges', 'bd-label-tabs'],
      ['standard', 'opt-corner-holes', 'bd-magnet-holes'],
      ['standard', 'opt-open-side', 'bd-wall-cutouts'],
      ['standard', 'opt-taper', 'bd-overhang'],
      ['standard', 'opt-fractional-edge', 'bd-half-grid'],
      ['standard', 'bd-lid-text', 'bd-lid'],
      ['standard', 'opt-lid-attachment', 'bd-lid'],
      ['standard', 'opt-lid-top-surface', 'bd-lid'],
      ['standard', 'opt-lid-extra-height', 'bd-lid'],
      ['standard', 'opt-font', 'bd-wall-text'],
      ['standard', 'opt-text-mode', 'bd-wall-text'],
      ['standard', 'opt-split-to-fit-bed', 'bd-print-fit'],
      ['standard', 'opt-split-connectors', 'bd-print-fit'],
      ['standard', 'opt-wall-connectors', 'bd-print-fit'],
      ['standard', 'place/center-in-bin', 'bd-interior'],
      ['standard', 'place/cut-depth', 'bd-interior'],
    ] as const)('in a %s bin, %s says why and points at %s', async (style, id, at) => {
      const read = readWith(style);
      stops.push(
        showOffSettings(() => read),
        markJumpReady('designer')
      );
      show('bd-base', 'bd-dimensions');
      show(at);
      await open(find(id));
      await vi.waitFor(() => expect(pointedAt()).toEqual([at]));
      expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
        read(id)?.reason,
      ]);
    });

    it('says why for every one of them', async () => {
      stops.push(markJumpReady('designer'));
      for (const style of ['solid', 'standard'] as const) {
        const read = readWith(style);
        const stop = showOffSettings(() => read);
        for (const it of entries.filter(({ routes }) => routes?.[0] === 'designer')) {
          const off = offSettingOf(it, read);
          document.body.replaceChildren();
          useToastStore.setState({ toasts: [] });
          show(it.target.controlId, ...(off?.at ? [off.at] : []));
          await open(it);
          const said = useToastStore.getState().toasts.map(({ message }) => message);
          expect(said, it.id).toEqual(off ? [off.reason] : []);
        }
        stop();
      }
    });

    it('says why on the baseplate too, once its panel knows', async () => {
      stops.push(markJumpReady('baseplate'));
      const jump = open(entry('bp-connectors', 'baseplate', ['baseplate']));
      stops.push(showOffSettings(() => () => ({ reason: 'One piece' })));
      show('bp-connectors');
      await jump;
      expect(pointedAt()).toEqual(['bp-connectors']);
      expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual(['One piece']);
    });
  });

  it('goes to what hides a setting of the baseplate, and says why', async () => {
    const stack = { reason: 'Turn off Vertical stack first', at: 'bp-stack' };
    stops.push(
      showOffSettings(() => () => stack),
      markJumpReady('baseplate')
    );
    show('bp-stack');
    const plate = entry('bp-screws', 'baseplate', ['baseplate']);
    await open(plate);
    expect(pointedAt()).toEqual(['bp-stack']);
    const said = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);
    expect(said()).toEqual([stack.reason]);

    route.page = 'baseplate';
    await open(plate);
    expect(said()).toHaveLength(1);
  });

  it('lands on the row inside the section', async () => {
    route.page = 'designer';
    show('bd-base', 'bd-magnets');
    await open(entry('bd-base', 'binDesigner', ['designer'], 'bd-magnets'));
    await vi.waitFor(() => expect(pointedAt()).toEqual(['bd-magnets']));
  });
});

describe('off a desktop', () => {
  const PHONE = 390;
  const TABLET = 820;
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const arrive = (jump: Promise<void>): Promise<void> => act(() => jump);

  function TabletSidebar() {
    const { leftPanelOpen, closeLeftPanel } = useTabletPanels(true);
    return (
      <TabletPanelOverlay isOpen={leftPanelOpen} onClose={closeLeftPanel} side="left">
        <Sidebar />
      </TabletPanelOverlay>
    );
  }
  const layoutEntries = getAllHelpEntries('layout').filter(
    (it): it is FeatureHelpEntry => it.kind === 'feature'
  );

  it('has entries of the Layout page to open', () => {
    expect(layoutEntries.length).toBeGreaterThan(5);
  });

  it.each(layoutEntries.map((it) => [it.target.controlId, it] as const))(
    'opens the closed sheet of a phone that holds %s',
    async (controlId, it) => {
      vi.stubGlobal('innerWidth', PHONE);
      route.page = 'baseplate';
      useMobileStore.getState().setMobileLayersTab('tools');
      render(
        <LocalMutationsProvider>
          <MobileLayout isMobileHelpOpen={false} setIsMobileHelpOpen={vi.fn()} saveStatus="idle" />
        </LocalMutationsProvider>
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await arrive(open(it));
      const sheet = screen.getByRole('dialog');
      expect(pointedAt()).toEqual([controlId]);
      expect(sheet.querySelector('.help-target-pulse')).toBeInTheDocument();
    }
  );

  it.each(layoutEntries.map((it) => [it.target.controlId, it] as const))(
    'opens the closed panel of a tablet that holds %s',
    async (controlId, it) => {
      vi.stubGlobal('innerWidth', TABLET);
      route.page = 'designer';
      render(
        <LocalMutationsProvider>
          <TabletSidebar />
        </LocalMutationsProvider>
      );
      expect(useViewStore.getState().leftPanelCollapsed).toBe(true);
      await arrive(open(it));
      expect(useViewStore.getState().leftPanelCollapsed).toBe(false);
      expect(pointedAt()).toEqual([controlId]);
    }
  );

  it.each([PHONE, TABLET])('opens the closed section Lid of Bins at %i px', async (width) => {
    vi.stubGlobal('innerWidth', width);
    route.page = 'baseplate';
    const jump = open(entry('bd-lid', 'binDesigner', ['designer']));
    expect(route.designer).toHaveBeenCalledOnce();
    render(<ParameterPanel />);
    await arrive(jump);
    expect(pointedAt()).toEqual(['bd-lid']);
    expect(document.querySelector('.help-target-pulse')?.closest('[inert], [hidden]')).toBeNull();
  });

  it.each([PHONE, TABLET])('says why a setting of Bins is off at %i px', async (width) => {
    vi.stubGlobal('innerWidth', width);
    route.page = 'layout';
    render(<ParameterPanel />);
    await arrive(open(entry('bd-lid-text', 'binDesigner', ['designer'])));
    await vi.waitFor(() => expect(pointedAt()).toEqual(['bd-lid']));
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('canOpen', () => {
  it('offers another page', () => {
    expect(canOpen(entry('bp-size', 'baseplate', ['baseplate']), 'layout')).toBe(true);
    expect(canOpen(entry('bd-lid', 'binDesigner', ['designer']), 'baseplate')).toBe(true);
    expect(canOpen(entry('drawer-size', 'sidebar:grid-size', ['layout']), 'designer')).toBe(true);
  });

  it('offers a setting of the open baseplate only while it shows', () => {
    const plate = entry('bp-connectors', 'baseplate', ['baseplate']);
    expect(canOpen(plate, 'baseplate')).toBe(false);
    show('bp-connectors');
    expect(canOpen(plate, 'baseplate')).toBe(true);
  });

  it('offers the switch that hides a setting of the open baseplate', () => {
    const plate = entry('bp-screws', 'baseplate', ['baseplate']);
    const stack = { reason: 'Turn off Vertical stack first', at: 'bp-stack' };
    show('bp-stack');
    expect(canOpen(plate, 'baseplate')).toBe(false);
    expect(canOpen(plate, 'baseplate', stack)).toBe(true);
  });

  it('has nowhere to go for a tip', () => {
    const { target: _target, ...tip } = entry('x', 'x');
    expect(canOpen({ ...tip, kind: 'tip' }, 'layout')).toBe(false);
  });
});
