import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { ControlAvailabilityContext } from '@/features/bin-designer/search/controlAvailability';
import { offSettings } from '@/features/bin-designer/search/offSettings';
import type { BinParams } from '@/features/bin-designer/types';
import type { TFunction } from '@/i18n';
import { showOffSettings, type OffSetting } from '@/shared/help/shownOffSettings';
import type { FeatureHelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { markJumpReady } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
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

describe('canOpen', () => {
  it('offers another page only on a desktop', () => {
    const plate = entry('bp-size', 'baseplate', ['baseplate']);
    expect(canOpen(plate, 'layout', true)).toBe(true);
    expect(canOpen(plate, 'layout', false)).toBe(false);
  });

  it('offers a setting of the open baseplate only while it shows', () => {
    const plate = entry('bp-connectors', 'baseplate', ['baseplate']);
    expect(canOpen(plate, 'baseplate', true)).toBe(false);
    show('bp-connectors');
    expect(canOpen(plate, 'baseplate', true)).toBe(true);
  });

  it('offers the switch that hides a setting of the open baseplate', () => {
    const plate = entry('bp-screws', 'baseplate', ['baseplate']);
    const stack = { reason: 'Turn off Vertical stack first', at: 'bp-stack' };
    show('bp-stack');
    expect(canOpen(plate, 'baseplate', true)).toBe(false);
    expect(canOpen(plate, 'baseplate', true, stack)).toBe(true);
  });

  it('has nowhere to go for a tip', () => {
    const { target: _target, ...tip } = entry('x', 'x');
    expect(canOpen({ ...tip, kind: 'tip' }, 'layout', true)).toBe(false);
  });
});
