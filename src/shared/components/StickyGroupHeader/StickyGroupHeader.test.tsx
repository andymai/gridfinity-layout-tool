import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { StickyGroupHeader } from './StickyGroupHeader';
import { findClassesWithoutCss } from '@/test/tailwindClasses';

describe('StickyGroupHeader', () => {
  it('renders title and children', () => {
    render(
      <StickyGroupHeader title="Test Section">
        <div>child content</div>
      </StickyGroupHeader>
    );

    expect(screen.getByText('Test Section')).toBeInTheDocument();
    expect(screen.getByText('child content')).toBeInTheDocument();
  });

  it('draws the badge in the strong info tone, which stays readable on its tint', () => {
    render(
      <StickyGroupHeader title="Bin list" badge="12">
        <div>content</div>
      </StickyGroupHeader>
    );

    const badge = screen.getByText('12');
    expect(badge).toHaveClass('bg-info-muted', 'text-info-strong');
    expect(badge).not.toHaveClass('text-info');
  });

  it('draws its focus ring for the keyboard, and not for a key after a click', () => {
    render(
      <StickyGroupHeader title="Shape">
        <div>content</div>
      </StickyGroupHeader>
    );
    const heading = screen.getByRole('button', { name: 'Shape' });
    expect(heading).toHaveClass('data-pointed:outline-none!');
    fireEvent.pointerDown(heading);
    fireEvent.keyDown(heading, { key: '3' });
    expect(heading).toHaveAttribute('data-pointed');
    fireEvent.keyDown(heading, { key: 'Enter' });
    expect(heading).not.toHaveAttribute('data-pointed');

    // A press that starts a scroll does not focus the heading, so no blur follows it.
    fireEvent.pointerDown(heading);
    fireEvent.pointerCancel(heading);
    const fromKeyboard = vi.spyOn(heading, 'matches').mockReturnValue(false);
    fireEvent.focus(heading);
    expect(heading).toHaveAttribute('data-pointed');
    fromKeyboard.mockReturnValue(true);
    fireEvent.focus(heading);
    expect(heading).not.toHaveAttribute('data-pointed');
  });

  it('collapses and expands on click', () => {
    render(
      <StickyGroupHeader title="Shape" defaultExpanded>
        <div>content</div>
      </StickyGroupHeader>
    );

    const button = screen.getByText('Shape').closest('button')!;
    expect(button).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows summary when collapsed', () => {
    render(
      <StickyGroupHeader title="Shape" defaultExpanded={false} summary="2x2x3u">
        <div>content</div>
      </StickyGroupHeader>
    );

    expect(screen.getByText('2x2x3u')).toBeInTheDocument();
  });

  it('keeps summary visible when expanded for quick-glance context', () => {
    render(
      <StickyGroupHeader title="Shape" defaultExpanded summary="2x2x3u">
        <div>content</div>
      </StickyGroupHeader>
    );

    expect(screen.getByText('2x2x3u')).toBeInTheDocument();
  });

  it('moves a long summary to its own line instead of cutting it', () => {
    for (const variant of ['default', 'band'] as const) {
      const { unmount } = render(
        <StickyGroupHeader title="Physical units" variant={variant} summary="42mm · 250×210mm">
          <div>content</div>
        </StickyGroupHeader>
      );

      const toggle = screen.getByRole('button', { name: /Physical units/ });
      expect(toggle).toHaveClass('flex-wrap');

      const summary = screen.getByText('42mm · 250×210mm');
      expect(summary).toHaveTextContent('42mm · 250×210mm');
      expect(toggle).toContainElement(summary);
      expect(summary).toHaveClass('ml-auto', 'shrink-0', 'max-w-full', 'truncate');
      expect(summary).not.toHaveClass('min-w-0');
      expect(screen.getByText('Physical units')).toHaveClass('whitespace-nowrap');
      unmount();
    }
  });

  describe('controlled mode', () => {
    it('reflects the controlled `expanded` prop on aria-expanded', () => {
      const { rerender } = render(
        <StickyGroupHeader title="Shape" expanded={false} onExpandedChange={() => {}}>
          <div>content</div>
        </StickyGroupHeader>
      );

      const button = screen.getByText('Shape').closest('button')!;
      expect(button).toHaveAttribute('aria-expanded', 'false');

      rerender(
        <StickyGroupHeader title="Shape" expanded={true} onExpandedChange={() => {}}>
          <div>content</div>
        </StickyGroupHeader>
      );
      expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    it('invokes onExpandedChange when the header is clicked', () => {
      const onExpandedChange = vi.fn();
      render(
        <StickyGroupHeader title="Shape" expanded={false} onExpandedChange={onExpandedChange}>
          <div>content</div>
        </StickyGroupHeader>
      );

      fireEvent.click(screen.getByText('Shape').closest('button')!);
      expect(onExpandedChange).toHaveBeenCalledWith(true);
    });

    it('does not update its own state when controlled (parent must drive)', () => {
      render(
        <StickyGroupHeader title="Shape" expanded={false} onExpandedChange={() => {}}>
          <div>content</div>
        </StickyGroupHeader>
      );

      const button = screen.getByText('Shape').closest('button')!;
      fireEvent.click(button);
      // Parent never updated `expanded` — header must stay closed.
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('puts the toggle inside a heading, so each group is a stop in heading navigation', () => {
    render(
      <StickyGroupHeader title="Layers">
        <div>Layer 1</div>
      </StickyGroupHeader>
    );
    const heading = screen.getByRole('heading', { level: 2, name: 'Layers' });
    expect(heading).toContainElement(screen.getByRole('button', { name: 'Layers' }));
  });

  it('keeps actions outside the toggle, so using one does not collapse the group', () => {
    const onAdd = vi.fn();
    render(
      <StickyGroupHeader
        title="Layers"
        actions={
          <button type="button" onClick={onAdd}>
            Add layer
          </button>
        }
      >
        <div>Layer 1</div>
      </StickyGroupHeader>
    );
    const toggle = screen.getByRole('button', { name: /Layers/ });
    const add = screen.getByRole('button', { name: 'Add layer' });
    expect(toggle).not.toContainElement(add);
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledOnce();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('links to its docs section in a new tab, below its content', () => {
    render(
      <StickyGroupHeader title="Layers" docsSection="layoutLayers">
        <div>content</div>
      </StickyGroupHeader>
    );

    const link = screen.getByRole('link', { name: 'Open the docs for Layers' });
    expect(link).toHaveAttribute('href', '/docs/layouts/layers');
    expect(link).toHaveAttribute('target', '_blank');
    const follows = screen.getByText('content').compareDocumentPosition(link);
    expect(follows).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('shows its tip on hover or focus where a pointer can hover, and keeps its actions in view', async () => {
    render(
      <StickyGroupHeader
        title="Layers"
        tip={<button type="button">Watch a clip</button>}
        actions={<button type="button">Add layer</button>}
      >
        <div>content</div>
      </StickyGroupHeader>
    );

    const tip = screen.getByRole('button', { name: 'Watch a clip' });
    expect(screen.getByRole('button', { name: /Layers/ })).not.toContainElement(tip);
    const help = tip.parentElement;
    if (!help) throw new Error('help group not found');
    expect(help).toHaveClass(
      '[@media(hover:hover)]:opacity-0',
      'group-hover/header:opacity-100',
      'group-focus-within/header:opacity-100',
      'has-[[aria-expanded=true]]:opacity-100'
    );
    expect(help).not.toContainElement(screen.getByRole('button', { name: 'Add layer' }));
    expect(help.closest('.group\\/header')).not.toBeNull();
    expect(await findClassesWithoutCss(help.classList)).toEqual([]);
  });

  it('adds no help group to a header with only actions', () => {
    const { container } = render(
      <StickyGroupHeader title="Layers" actions={<button type="button">Add layer</button>}>
        <div>content</div>
      </StickyGroupHeader>
    );

    const add = screen.getByRole('button', { name: 'Add layer' });
    expect(add.parentElement?.children).toHaveLength(1);
    expect(container.querySelector('[class*="group-hover/header"]')).toBeNull();
  });

  it('shows no docs link without a section', () => {
    render(
      <StickyGroupHeader title="Layers">
        <div>content</div>
      </StickyGroupHeader>
    );

    expect(screen.queryByRole('link')).toBeNull();
  });

  it('marks which variant it renders', () => {
    const { container } = render(
      <>
        <StickyGroupHeader title="Plain">
          <div>content</div>
        </StickyGroupHeader>
        <StickyGroupHeader title="Group" variant="band">
          <div>content</div>
        </StickyGroupHeader>
      </>
    );
    const variants = [...container.querySelectorAll('[data-variant]')].map((el) =>
      el.getAttribute('data-variant')
    );
    expect(variants).toEqual(['default', 'band']);
  });

  it('gives its height to what has to stay clear of it, also when its summary wraps', () => {
    let height = 41;
    let resize = (): void => {};
    class Sizes extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        resize = () => callback([], this);
      }
    }
    vi.stubGlobal('ResizeObserver', Sizes);
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 0, 280, height));
    const { container } = render(
      <StickyGroupHeader title="Base" summary="Magnets · Screws · Lightweight">
        <div>content</div>
      </StickyGroupHeader>
    );
    const root = container.querySelector<HTMLElement>('[data-variant]');
    resize();
    expect(root?.style.getPropertyValue('--bar-height')).toBe('41px');
    height = 61;
    resize();
    expect(root?.style.getPropertyValue('--bar-height')).toBe('61px');
    // Behind the rail of a collapsed panel. A jump that opens it scrolls before the next measure.
    height = 0;
    resize();
    expect(root?.style.getPropertyValue('--bar-height')).toBe('61px');
    rect.mockRestore();
    vi.unstubAllGlobals();
  });

  describe('band edge while stuck', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    function stubObserver() {
      const observer: { report?: (isIntersecting: boolean, top: number) => void } = {};
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(callback: IntersectionObserverCallback) {
            observer.report = (isIntersecting, top) => {
              const entry = {
                isIntersecting,
                boundingClientRect: { top },
                rootBounds: { top: 0 },
              } as unknown as IntersectionObserverEntry;
              callback([entry], this as unknown as IntersectionObserver);
            };
          }
          observe() {}
          disconnect() {}
        }
      );
      return observer;
    }

    it('shows its edge only once the group has scrolled past the top', () => {
      const observer = stubObserver();
      render(
        <StickyGroupHeader title="Shape" variant="band">
          <div>content</div>
        </StickyGroupHeader>
      );
      const bar = screen.getByRole('heading', { name: 'Shape' }).parentElement;
      expect(bar).not.toHaveAttribute('data-stuck');

      act(() => observer.report?.(false, -40));
      expect(bar).toHaveAttribute('data-stuck');

      act(() => observer.report?.(true, 12));
      expect(bar).not.toHaveAttribute('data-stuck');
    });

    it('stays unstuck while the group is still below the scroll area', () => {
      const observer = stubObserver();
      render(
        <StickyGroupHeader title="Lid" variant="band">
          <div>content</div>
        </StickyGroupHeader>
      );
      act(() => observer.report?.(false, 900));
      expect(screen.getByRole('heading', { name: 'Lid' }).parentElement).not.toHaveAttribute(
        'data-stuck'
      );
    });
  });

  describe('in a list that opens one section at a time', () => {
    const place = { index: 1, count: 6 };
    const section = (expanded: boolean) => (
      <div data-testid="list" style={{ overflowY: 'auto' }}>
        <StickyGroupHeader
          variant="band"
          title="Top"
          place={place}
          expanded={expanded}
          onExpandedChange={vi.fn()}
        >
          <p>content</p>
        </StickyGroupHeader>
      </div>
    );

    it('has a place among the headings, with styles for all of it', async () => {
      const { container } = render(section(true));
      const root = container.querySelector('[data-variant="band"]');
      if (!root) throw new Error('no section');
      expect(root).toHaveStyle({ '--before': '1', '--after': '4' });
      const classes = [root, ...root.children].flatMap((el) => [...el.classList]);
      expect(classes.filter((name) => name.startsWith('tall-sections:')).length).toBeGreaterThan(4);
      const own = classes.filter((name) => !name.startsWith('group/'));
      expect(await findClassesWithoutCss(own)).toEqual([]);
    });

    /** Opens a section in a list from 0 to 500, with 40 for the bars above it and 80 for those below. */
    const openAt = (top: number, height: number, still = false) => {
      document.documentElement.dataset.reduceMotion = String(still);
      const { rerender, container } = render(section(false));
      const list = screen.getByTestId('list');
      const scrollBy = vi.fn();
      list.scrollBy = scrollBy;
      const [marker, bar, body] = container.querySelector('[data-variant="band"]')?.children ?? [];
      if (!(bar instanceof HTMLElement)) throw new Error('no bar');
      Object.assign(bar.style, { top: '40px', bottom: '80px' });
      list.getBoundingClientRect = () => new DOMRect(0, 0, 300, 500);
      marker.getBoundingClientRect = () => new DOMRect(0, top, 300, 0);
      body.getBoundingClientRect = () => new DOMRect(0, top + 40, 300, height);
      rerender(section(true));
      delete document.documentElement.dataset.reduceMotion;
      return scrollBy;
    };

    it.each([
      ['jumps back to its start when that is above the bars', -400, 200, -440, 'instant'],
      ['moves up to its place when it is longer than the room', 240, 900, 200, 'smooth'],
      ['moves up only by what is cut off', 240, 200, 60, 'smooth'],
    ])('%s', (_, top, height, by, behavior) => {
      expect(openAt(top, height).mock.calls).toEqual([[{ top: by, behavior }]]);
    });

    it('stays where it is when all of it shows', () => {
      expect(openAt(240, 100)).not.toHaveBeenCalled();
    });

    it('moves at once with Reduce motion on', () => {
      expect(openAt(240, 200, true)).toHaveBeenCalledWith({ top: 60, behavior: 'instant' });
    });
  });
});
