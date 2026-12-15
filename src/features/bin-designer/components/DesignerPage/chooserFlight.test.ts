import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendChooserToSwitcher } from '@/features/bin-designer/components/DesignerPage/chooserFlight';

const GLOW = 'tool-switcher-glow';

interface FakeAnimation {
  readonly el: Element;
  readonly keyframes: Keyframe[];
  onfinish: (() => void) | null;
}

let animations: FakeAnimation[] = [];

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect;
}

function place(selector: string, box: DOMRect): void {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`No ${selector}`);
  el.getBoundingClientRect = () => box;
}

function tab(tool: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-tool="${tool}"]`);
  if (!el) throw new Error(`No ${tool} tab`);
  return el;
}

function select(tool: string): void {
  document.querySelectorAll('[data-tool]').forEach((el) => {
    el.setAttribute('aria-selected', String(el.getAttribute('data-tool') === tool));
  });
}

const switcher = (): Element | null => document.querySelector('[data-tool-switcher]');
const copies = (): Element[] => [...document.querySelectorAll('body > [inert]')];
const moves = (): FakeAnimation[] =>
  animations.filter(({ keyframes }) => keyframes.some((frame) => 'transform' in frame));
const finishAll = (): void => {
  const running = animations;
  animations = [];
  running.forEach((animation) => animation.onfinish?.());
};

function mockReducedMotion(reduced: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: reduced && query.includes('reduce') }) as MediaQueryList
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  animations = [];
  document.body.innerHTML = `
    <main>
      <div data-tool-switcher role="tablist">
        <button role="tab" data-tool="planner" aria-selected="false"><svg></svg></button>
        <button role="tab" data-tool="designer" aria-selected="true"><svg></svg></button>
        <button role="tab" data-tool="baseplate" aria-selected="false"><svg></svg></button>
      </div>
      <div data-chooser-card role="dialog" aria-labelledby="card-title">
        <h3 id="card-title">Title</h3>
        <button data-chooser-choice="layout"><svg></svg></button>
        <button data-chooser-choice="bin"><svg></svg></button>
        <button data-chooser-choice="baseplate"><svg></svg></button>
      </div>
    </main>`;
  place('[data-chooser-card]', rect(600, 300, 400, 300));
  place('[data-chooser-choice="layout"] svg', rect(620, 360, 20, 20));
  place('[data-tool-switcher]', rect(16, 8, 270, 30));
  place('[data-tool="planner"]', rect(20, 12, 80, 24));
  place('[data-tool="planner"] svg', rect(32, 16, 16, 16));
  mockReducedMotion(false);
  Element.prototype.animate = function (this: Element, keyframes: unknown) {
    const animation: FakeAnimation = {
      el: this,
      keyframes: keyframes as Keyframe[],
      onfinish: null,
    };
    animations.push(animation);
    return animation as unknown as Animation;
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'animate');
  delete document.documentElement.dataset.reduceMotion;
  document.body.innerHTML = '';
});

describe('sendChooserToSwitcher', () => {
  it('lands the card and its glyph on the tab of the choice, then glows the tab', () => {
    sendChooserToSwitcher('layout');
    select('planner');
    vi.advanceTimersByTime(100);

    const [glyph, , shell] = moves();
    expect(glyph.el.tagName.toLowerCase()).toBe('svg');
    expect(glyph.keyframes.at(-1)?.transform).toBe('translate(-590px, -346px) scale(0.8, 0.8)');
    expect(shell.keyframes[0].transform).toBe('translate(0px, 0px) scale(1, 1)');
    expect(shell.keyframes.at(-1)?.transform).toBe('translate(-740px, -426px) scale(0.2, 0.08)');
    expect(tab('planner')).not.toHaveClass(GLOW);

    finishAll();
    expect(tab('planner')).toHaveClass(GLOW);
    finishAll();
    expect(copies()).toEqual([]);

    vi.advanceTimersByTime(1500);
    expect(tab('planner')).not.toHaveClass(GLOW);
  });

  it('lands on the tab where the new page puts it', () => {
    sendChooserToSwitcher('layout');
    place('[data-tool="planner"]', rect(20, 40, 80, 24));
    place('[data-tool="planner"] svg', rect(32, 44, 16, 16));
    select('planner');
    vi.advanceTimersByTime(200);

    const [glyph, , shell] = moves();
    expect(glyph.keyframes.at(-1)?.transform).toBe('translate(-590px, -318px) scale(0.8, 0.8)');
    expect(shell.keyframes.at(-1)?.transform).toBe('translate(-740px, -398px) scale(0.2, 0.08)');
  });

  it('waits for the new page before it flies, and flies anyway when the page is slow', () => {
    sendChooserToSwitcher('baseplate');
    vi.advanceTimersByTime(300);
    expect(animations).toEqual([]);
    expect(copies().length).toBeGreaterThan(0);

    vi.advanceTimersByTime(400);
    expect(moves().length).toBeGreaterThan(0);
    finishAll();
    expect(tab('baseplate')).not.toHaveClass(GLOW);

    select('baseplate');
    vi.advanceTimersByTime(50);
    expect(tab('baseplate')).toHaveClass(GLOW);
  });

  it('keeps the copies away from the pointer, the keyboard and screen readers', () => {
    sendChooserToSwitcher('layout');
    expect(copies()).toHaveLength(3);
    for (const copy of copies()) {
      expect(copy).toHaveAttribute('aria-hidden', 'true');
      expect(copy).not.toHaveAttribute('role');
      expect(copy).toHaveStyle({ pointerEvents: 'none' });
    }
    expect(document.querySelectorAll('#card-title')).toHaveLength(1);
  });

  it.each(['explore', 'dismissed'] as const)('"%s" lands on the whole switcher', (choice) => {
    sendChooserToSwitcher(choice);
    vi.advanceTimersByTime(100);
    finishAll();
    expect(switcher()).toHaveClass(GLOW);
    expect(document.querySelector(`[data-tool].${GLOW}`)).toBeNull();
  });

  it('only fades the card when the maker starts to edit', () => {
    sendChooserToSwitcher('edited');
    expect(moves()).toEqual([]);
    finishAll();
    expect(copies()).toEqual([]);
    vi.advanceTimersByTime(2500);
    expect(document.querySelector(`.${GLOW}`)).toBeNull();
  });

  it('glows the tab without a flight when the system asks for reduced motion', () => {
    mockReducedMotion(true);
    sendChooserToSwitcher('bin');
    expect(animations).toEqual([]);
    expect(copies()).toEqual([]);
    expect(tab('designer')).toHaveClass(GLOW);
  });

  it("glows the tab without a flight when the app's own Reduce motion is on", () => {
    document.documentElement.dataset.reduceMotion = 'true';
    sendChooserToSwitcher('bin');
    expect(animations).toEqual([]);
    expect(copies()).toEqual([]);
    expect(tab('designer')).toHaveClass(GLOW);
  });

  it('does nothing when the card is not on screen', () => {
    document.querySelector('[data-chooser-card]')?.remove();
    sendChooserToSwitcher('layout');
    select('planner');
    vi.advanceTimersByTime(2500);
    expect(copies()).toEqual([]);
    expect(document.querySelector(`.${GLOW}`)).toBeNull();
  });
});
