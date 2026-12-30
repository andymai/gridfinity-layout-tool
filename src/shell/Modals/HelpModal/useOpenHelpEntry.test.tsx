import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { showOffSettings } from '@/features/bin-designer/search/controlAvailability';
import type { FeatureHelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { markJumpReady } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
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

  it('has nowhere to go for a tip', () => {
    const { target: _target, ...tip } = entry('x', 'x');
    expect(canOpen({ ...tip, kind: 'tip' }, 'layout', true)).toBe(false);
  });
});
