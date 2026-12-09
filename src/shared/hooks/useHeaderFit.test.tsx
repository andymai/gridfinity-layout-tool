import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useHeaderFit } from './useHeaderFit';

const RIGHT = 1000;
const OTHER = 100;

interface Scene {
  /** The width of the part at each form. */
  widths: number[];
  /** The right edge of the controls at the left of the row. */
  leftEnd: number;
  hasLeft: boolean;
}

const scene: Scene = { widths: [], leftEnd: 0, hasLeft: true };
const resizes: (() => void)[] = [];

function box(left: number, right: number): DOMRect {
  return {
    left,
    right,
    width: right - left,
    top: 0,
    bottom: 48,
    height: 48,
    x: left,
    y: 0,
  } as DOMRect;
}

function boxOf(el: Element): DOMRect {
  const part = document.querySelector('[data-testid="part"]');
  const own = scene.widths[Number(part?.getAttribute('data-form') ?? 0)] ?? 0;
  switch (el.getAttribute('data-testid')) {
    case 'part':
      return box(RIGHT - own, RIGHT);
    case 'other':
      return box(RIGHT - own - OTHER, RIGHT - own);
    case 'row':
      return box(scene.leftEnd, RIGHT);
    case 'left':
      return box(0, scene.leftEnd);
    case 'header':
      return box(0, RIGHT);
    default:
      return box(0, 0);
  }
}

function Bar({ forms, label, folded = false }: { forms: number; label: string; folded?: boolean }) {
  const { part, form } = useHeaderFit(forms, label);
  return (
    <header data-testid="header">
      {scene.hasLeft && <div data-testid="left" />}
      <div data-testid="row">
        <div data-testid="other" />
        {!folded && <div ref={part} data-testid="part" data-form={form} />}
      </div>
    </header>
  );
}

function form(): number {
  return Number(screen.getByTestId('part').getAttribute('data-form'));
}

function resize(): void {
  act(() => {
    for (const fit of [...resizes]) fit();
  });
}

describe('useHeaderFit', () => {
  beforeEach(() => {
    scene.widths = [600, 500, 400, 300];
    scene.leftEnd = 200;
    scene.hasLeft = true;
    resizes.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly fit: () => void;
        constructor(fit: () => void) {
          this.fit = fit;
          resizes.push(fit);
        }
        observe(): void {}
        disconnect(): void {
          const at = resizes.indexOf(this.fit);
          if (at >= 0) resizes.splice(at, 1);
        }
      }
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      return boxOf(this);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps the fullest form while the row has room for it', () => {
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(0);
  });

  it('steps down to the first form that fits beside its neighbours', () => {
    scene.leftEnd = 450;
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(2);
  });

  it('stops at the last form when no form fits', () => {
    scene.leftEnd = 900;
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(3);
  });

  it('goes back to the fullest form that fits when the row gets room', () => {
    scene.leftEnd = 900;
    render(<Bar forms={4} label="a" />);
    scene.leftEnd = 350;
    resize();
    expect(form()).toBe(1);
    scene.leftEnd = 200;
    resize();
    expect(form()).toBe(0);
  });

  it('counts the whole header as room when nothing is at the left of the row', () => {
    scene.hasLeft = false;
    scene.leftEnd = 900;
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(0);
  });

  it('measures each form again when the key changes', () => {
    scene.leftEnd = 350;
    const { rerender } = render(<Bar forms={4} label="a" />);
    expect(form()).toBe(1);

    scene.widths = [520, 500, 400, 300];
    rerender(<Bar forms={4} label="b" />);
    expect(form()).toBe(0);
  });

  it('measures each form again when the shown form changes width', () => {
    scene.leftEnd = 350;
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(1);

    scene.widths = [520, 480, 400, 300];
    resize();
    expect(form()).toBe(0);
  });

  it('starts to fit a part that mounts after the hook', () => {
    scene.leftEnd = 450;
    const { rerender } = render(<Bar forms={4} label="a" folded />);
    rerender(<Bar forms={4} label="a" />);
    expect(form()).toBe(2);
    scene.leftEnd = 200;
    resize();
    expect(form()).toBe(0);
  });

  it('stops when its part goes away, and starts again when the part comes back', () => {
    const { rerender } = render(<Bar forms={4} label="a" />);
    rerender(<Bar forms={4} label="a" folded />);
    expect(resizes).toHaveLength(0);
    scene.leftEnd = 900;
    rerender(<Bar forms={4} label="a" />);
    expect(form()).toBe(3);
  });

  it('keeps the fullest form where the page has no layout', () => {
    scene.widths = [];
    scene.leftEnd = 900;
    render(<Bar forms={4} label="a" />);
    expect(form()).toBe(0);
  });
});
