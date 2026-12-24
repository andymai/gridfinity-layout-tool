import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Collapsible, Field, Input, Tabs, showLabelProps } from '@/design-system';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { FieldLabel, SubHeader } from '@/shared/components/PanelText';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { markJumpReady } from '@/shared/help/helpJumpDispatcher';
import type { HelpRoute } from '@/shared/help/helpEntry';
import { controlFinder, findShownControl, noteOpenTool, pointAtControl } from './shownControl';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

// A fold opens from a native listener. A synchronous act flushes that
// update, and the wait for the open fold then resolves outside it.
function point(row: HTMLElement): Promise<boolean> {
  let landed: Promise<boolean> = Promise.resolve(false);
  act(() => {
    landed = pointAtControl(row);
  });
  return landed;
}

const toggle = (label: string) => (
  <FeatureToggle label={label} checked={false} onChange={() => undefined} />
);

describe('findShownControl', () => {
  it('finds the row that a label names, by its text in any case and spacing', () => {
    render(toggle('Stacking lip'));
    const row = findShownControl('  stacking   LIP ');
    expect(row).toHaveTextContent('Stacking lip');
    expect(row).toContainElement(screen.getByRole('switch'));
  });

  it('finds a stepper label that the answer writes with its unit', () => {
    render(toggle('Grid shift'));
    expect(findShownControl('Grid shift (mm)')).not.toBeNull();
  });

  it('skips the labels inside the Ask AI panel', () => {
    render(
      <section id="ask-ai-panel">
        <SubHeader>Padding</SubHeader>
      </section>
    );
    expect(findShownControl('Padding')).toBeNull();
  });

  it('prefers a section header over a settings row of the same name', () => {
    render(
      <>
        {toggle('Connectors')}
        <Collapsible title="Connectors">{toggle('Wall connectors')}</Collapsible>
      </>
    );
    expect(findShownControl('Connectors')?.tagName).not.toBe('LABEL');
    expect(findShownControl('Connectors')).toContainElement(
      screen.getByRole('button', { name: 'Connectors' })
    );
  });

  it('names nothing when two rows of the top rank share the name', () => {
    render(
      <>
        {toggle('Clearance')}
        {toggle('Clearance')}
      </>
    );
    expect(findShownControl('Clearance')).toBeNull();
  });

  it('counts a field and the input inside it with the same label as one control', () => {
    render(
      <Field label="Width" htmlFor="w">
        <Field label="Width">
          <Input id="w" />
        </Field>
      </Field>
    );
    expect(findShownControl('Width')).toContainElement(screen.getByRole('textbox'));
  });

  it('names nothing for a control that a closed region hides with no fold to open it', () => {
    render(<div inert>{toggle('Magnet holes')}</div>);
    expect(findShownControl('Magnet holes')).toBeNull();
  });

  it('names a control in a closed fold, which opens to show it', () => {
    render(
      <StickyGroupHeader title="Base" defaultExpanded={false}>
        {toggle('Magnet holes')}
      </StickyGroupHeader>
    );
    expect(findShownControl('Magnet holes')).not.toBeNull();
  });
});

describe('pointAtControl', () => {
  it('opens each fold around the control, then focuses its switch and pulses it', async () => {
    render(
      <StickyGroupHeader title="Base" defaultExpanded={false}>
        <MoreDisclosure label="Magnets">{toggle('Magnet holes')}</MoreDisclosure>
      </StickyGroupHeader>
    );
    const row = findShownControl('Magnet holes');
    expect(row).not.toBeNull();
    if (!row) return;

    await expect(point(row)).resolves.toBe(true);
    expect(row.closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('switch', { name: 'Magnet holes' })).toHaveFocus();
    expect(row).toHaveClass('help-target-pulse');
  });

  it('opens the tab that holds the control', async () => {
    function Panel() {
      const [tab, setTab] = useState('shape');
      return (
        <Tabs.Root>
          <Tabs.List
            aria-label="Groups"
            activeTab={tab}
            onChange={setTab}
            tabs={[
              { id: 'shape', label: 'Shape' },
              { id: 'base', label: 'Base' },
            ]}
          />
          <Tabs.Panel tabId="shape" activeTab={tab} keepMounted>
            {toggle('Stacking lip')}
          </Tabs.Panel>
          <Tabs.Panel tabId="base" activeTab={tab} keepMounted>
            {toggle('Magnet holes')}
          </Tabs.Panel>
        </Tabs.Root>
      );
    }
    render(<Panel />);
    const row = findShownControl('Magnet holes');
    if (!row) throw new Error('no row');

    await expect(point(row)).resolves.toBe(true);
    expect(screen.getByRole('tab', { name: 'Base' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('switch', { name: 'Magnet holes' })).toHaveFocus();
  });

  it('keeps focus on a marked label that is the control itself, such as a tile', async () => {
    render(
      <div role="radiogroup" aria-label="Interior">
        <button type="button" role="radio" aria-checked {...showLabelProps('Grid dividers', 'row')}>
          Grid dividers
        </button>
        <button type="button" role="radio" aria-checked={false} tabIndex={-1}>
          Bento
        </button>
      </div>
    );
    const tile = findShownControl('Grid dividers');
    if (!tile) throw new Error('no tile');
    await expect(point(tile)).resolves.toBe(true);
    expect(screen.getByRole('radio', { name: 'Grid dividers' })).toHaveFocus();
  });

  it('focuses the control under a label that stands above it', async () => {
    render(
      <div>
        <FieldLabel>Width</FieldLabel>
        <Input aria-label="Width in units" />
      </div>
    );
    const label = findShownControl('Width');
    if (!label) throw new Error('no label');
    await expect(point(label)).resolves.toBe(true);
    expect(screen.getByRole('textbox', { name: 'Width in units' })).toHaveFocus();
  });

  it('focuses the control under a label, and not the info dot in the label', async () => {
    render(
      <div>
        <FieldLabel info="Which sides open.">Hinge side</FieldLabel>
        <Input aria-label="Side" />
      </div>
    );
    const label = findShownControl('Hinge side');
    if (!label) throw new Error('no label');
    await expect(point(label)).resolves.toBe(true);
    expect(screen.getByRole('textbox', { name: 'Side' })).toHaveFocus();
  });

  it('gives up when no fold opens the control in time', async () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<div inert>{toggle('Magnet holes')}</div>);
      const row = container.querySelector<HTMLElement>('[data-show-label]');
      if (!row) throw new Error('no row');
      const landed = pointAtControl(row);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      await expect(landed).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('controlFinder into another tool', () => {
  const textOf = (key: string): readonly string[] => [key.split('.').at(-1) ?? key];
  const designer = {
    tool: 'designer' as const,
    targets: [
      { key: 'binDesigner.Lid', target: { surface: 'binDesigner:lid', controlId: 'lid' } },
      { key: 'binDesigner.Grid unit', target: { surface: 'binDesigner:base', controlId: 'gu' } },
    ],
  };
  const baseplate = {
    tool: 'baseplate' as const,
    targets: [
      { key: 'baseplate.Grid unit', target: { surface: 'baseplate:units', controlId: 'bgu' } },
    ],
  };

  it('opens the tool that holds the label, waits for its panel, then points at the control', async () => {
    const opened: HelpRoute[] = [];
    const open = (tool: HelpRoute): Promise<void> => {
      opened.push(tool);
      return Promise.resolve();
    };
    const jumps: string[] = [];
    const listen = (event: Event): void => void jumps.push(event.type);
    window.addEventListener('help-jump:binDesigner:lid', listen);
    const jump = controlFinder([], textOf, { tools: [designer, baseplate], open })('Lid');
    expect(jump).not.toBeNull();
    jump?.();
    await waitFor(() => expect(opened).toEqual(['designer']));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jumps).toEqual([]);

    const stop = markJumpReady('designer');
    await waitFor(() => expect(jumps).toEqual(['help-jump:binDesigner:lid']));
    stop();
    window.removeEventListener('help-jump:binDesigner:lid', listen);
  });

  const heard: (() => void)[] = [];
  afterEach(() => heard.splice(0).forEach((stop) => stop()));
  const listenFor = (name: string): string[] => {
    const jumps: string[] = [];
    const listen = (event: Event): void => void jumps.push(event.type);
    window.addEventListener(name, listen);
    heard.push(() => window.removeEventListener(name, listen));
    return jumps;
  };
  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('lets a newer click end a jump that waits for its tool, also a click in the open tool', async () => {
    const open = vi.fn((_tool: HelpRoute) => Promise.resolve());
    const jumps = listenFor('help-jump:binDesigner:lid');
    const find = controlFinder([], textOf, { tools: [designer, baseplate], open });
    find('Lid')?.();
    find('Lid')?.();
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    let stop = markJumpReady('designer');
    await waitFor(() => expect(jumps).toHaveLength(1));
    await tick();
    expect(jumps).toHaveLength(1);
    stop();

    const here = [{ key: 'layout.Here', target: { surface: 'sidebar:x', controlId: 'here' } }];
    find('Lid')?.();
    await waitFor(() => expect(open).toHaveBeenCalledTimes(3));
    controlFinder(here, textOf, { tools: [designer], open })('Here')?.();
    stop = markJumpReady('designer');
    await tick();
    expect(jumps).toHaveLength(1);
    stop();
  });

  it('ends a waiting jump when the reader leaves the tool that it opened, not on the way there', async () => {
    const open = vi.fn((_tool: HelpRoute) => Promise.resolve());
    const jumps = listenFor('help-jump:binDesigner:lid');
    const find = controlFinder([], textOf, { tools: [designer, baseplate], open });
    find('Lid')?.();
    await waitFor(() => expect(open).toHaveBeenCalledOnce());
    noteOpenTool('layout');
    noteOpenTool('designer');
    noteOpenTool('layout');
    let stop = markJumpReady('designer');
    await tick();
    expect(jumps).toEqual([]);
    stop();

    find('Lid')?.();
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    noteOpenTool('baseplate');
    noteOpenTool('designer');
    stop = markJumpReady('designer');
    await waitFor(() => expect(jumps).toEqual(['help-jump:binDesigner:lid']));
    stop();
  });

  it('checks the control again once its tool shows, and points at none that the tool lacks', async () => {
    const open = vi.fn((_tool: HelpRoute) => Promise.resolve());
    const jumps = listenFor('help-jump:binDesigner:lid');
    let lid = true;
    const [first] = designer.targets;
    if (first === undefined) throw new Error('no target');
    const tools = [{ tool: 'designer' as const, targets: [{ ...first, available: () => lid }] }];
    const jump = controlFinder([], textOf, { tools, open })('Lid');
    expect(jump).not.toBeNull();
    jump?.();
    await waitFor(() => expect(open).toHaveBeenCalledOnce());
    lid = false;
    const stop = markJumpReady('designer');
    await tick();
    expect(jumps).toEqual([]);
    stop();
  });

  it('names nothing for a label that two other tools share', () => {
    const open = vi.fn(() => Promise.resolve());
    expect(
      controlFinder([], textOf, { tools: [designer, baseplate], open })('Grid unit')
    ).toBeNull();
  });

  it('points in the open tool first, and opens no tool', () => {
    const open = vi.fn(() => Promise.resolve());
    const here = [{ key: 'layout.Lid', target: { surface: 'sidebar:x', controlId: 'here' } }];
    const jump = controlFinder(here, textOf, { tools: [designer], open })('Lid');
    jump?.();
    expect(jump).not.toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});
