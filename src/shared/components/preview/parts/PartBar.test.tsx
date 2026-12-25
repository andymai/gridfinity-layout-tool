import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from './PartBar';
import { PartBar } from './PartBar';

const handle = createRef<PartBarHandle>();

it('has a button for each thing that can be done', () => {
  const [onEdit, onHide, onAsk, onRemove] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const { rerender } = render(<PartBar handle={handle} label="Scoop" />);
  act(() => handle.current?.moveTo({ left: 100, right: 300, top: 200, bottom: 300 }));
  expect(screen.getByRole('toolbar', { name: 'Scoop' })).toBeVisible();
  expect(screen.queryAllByRole('button')).toEqual([]);
  rerender(<PartBar handle={handle} label="Scoop" {...{ onEdit, onHide, onAsk, onRemove }} />);
  // Hide only changes the view, so it stands apart from Remove.
  const names = ['Edit', 'Hide', 'Ask AI', 'Remove'];
  expect(screen.getAllByRole('button').map((el) => el.textContent)).toEqual(names);
  for (const name of ['Edit', 'Hide', 'Remove']) {
    fireEvent.click(screen.getByRole('button', { name }));
  }
  for (const press of [onEdit, onHide, onRemove]) expect(press).toHaveBeenCalledOnce();
});

describe('a question about the part', () => {
  const onAsk = vi.fn();
  const field = () => screen.queryByRole('textbox', { name: 'Your question' });
  const press = (name: string): void => {
    fireEvent.click(screen.getByRole('button', { name }));
  };
  const write = (value: string): void => {
    fireEvent.change(field() ?? document.body, { target: { value } });
  };
  const key = (name: string, more = {}): boolean =>
    fireEvent.keyDown(field() ?? document.body, { key: name, ...more });
  const view = (label: string, asksAs?: string) => (
    <PartBar {...{ handle, label, asksAs, onAsk }} onEdit={vi.fn()} numbers={<i>sizes</i>} />
  );
  const show = (...of: Parameters<typeof view>) => {
    const { rerender } = render(view(...of));
    act(() => handle.current?.moveTo({ left: 100, right: 300, top: 200, bottom: 300 }));
    return (...next: Parameters<typeof view>) => rerender(view(...next));
  };
  beforeEach(() => {
    onAsk.mockReset();
    useAskAiEntry.setState({ begun: '' });
  });

  it('is typed in a field that takes the place of the rest, and goes with the name of the part', () => {
    show('Divider', 'Divider (Comp 1 ↔ Comp 2)');
    press('Ask AI');
    expect(field()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByText('sizes')).toBeNull();
    write('  Make it lower ');
    key('Enter');
    expect(onAsk.mock.calls).toEqual([['Divider (Comp 1 ↔ Comp 2): Make it lower']]);
    expect(field()).toBeNull();
    expect(screen.getByText('sizes')).toBeVisible();
    press('Ask AI');
    expect(field()).toHaveValue('');
  });

  it('goes with Send too, but not empty, nor with a key that is part of the writing', () => {
    show('Scoop');
    press('Ask AI');
    write('  ');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    key('Enter');
    write('Why?');
    key('Enter', { shiftKey: true });
    key('Enter', { isComposing: true });
    expect(onAsk).not.toHaveBeenCalled();
    press('Send');
    expect(onAsk).toHaveBeenCalledWith('Scoop: Why?');
  });

  it('stays unsent for later when the field closes, which leaves the part selected', () => {
    show('Scoop');
    const onKey = vi.fn();
    window.addEventListener('keydown', onKey);
    press('Ask AI');
    write('Wider');
    key('Escape');
    window.removeEventListener('keydown', onKey);
    expect(onKey).not.toHaveBeenCalled();
    expect(field()).toBeNull();
    expect(screen.getByRole('button', { name: 'Ask AI' })).toHaveFocus();
    press('Ask AI');
    expect(field()).toHaveValue('Wider');
    press('Close');
    expect(field()).toBeNull();
  });

  it('goes along to the next part once it has words', () => {
    const next = show('Left wall');
    press('Ask AI');
    next('Right wall');
    expect(field()).toBeNull();
    press('Ask AI');
    write('Thicker');
    next('Back wall');
    key('Enter');
    expect(onAsk).toHaveBeenCalledWith('Back wall: Thicker');
  });

  it('can be written anew after it went along to the next part', () => {
    const next = show('Left wall');
    press('Ask AI');
    write('Thicker');
    next('Back wall');
    write('');
    expect(field()).toHaveFocus();
  });

  it('fits in the question field of Ask AI with any name, so that it can go along', () => {
    const next = show('Scoop');
    press('Ask AI');
    write('x'.repeat(Number(field()?.getAttribute('maxlength'))));
    next('Divider', 'Divider '.repeat(30));
    key('Enter');
    const [question] = onAsk.mock.calls[0] as [string];
    expect(question.length).toBe(1000);
  });
});

it('stays off a panel at the right of the view', () => {
  const size = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  render(
    <>
      <PartBar handle={handle} label="Scoop" />
      <div data-at-right="" data-testid="panel" />
    </>
  );
  screen.getByTestId('panel').getBoundingClientRect = () => new DOMRect(750, 48, 240, 236);
  act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
  expect(screen.getByRole('toolbar').style.transform).toBe('translate(742px, 188px)');
  size.mockRestore();
  height.mockRestore();
});

it('steps aside for a panel that leaves it no room, and is back once that closes', () => {
  const size = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  const view = () => (
    <>
      <PartBar handle={handle} label="Scoop" />
      <div data-at-right="" data-testid="panel" />
    </>
  );
  const { rerender } = render(view());
  const showPanel = (width: number): void => {
    screen.getByTestId('panel').getBoundingClientRect = () => new DOMRect(4, 48, width, 548);
    rerender(view());
  };
  act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
  expect(screen.getByRole('toolbar')).toBeVisible();
  showPanel(990);
  act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
  expect(screen.getByRole('toolbar', { hidden: true })).not.toBeVisible();
  showPanel(0);
  expect(screen.getByRole('toolbar')).toBeVisible();
  size.mockRestore();
  height.mockRestore();
});

it('stays off the view cube, which is not part of the page', () => {
  const size = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  const at = (viewCube: boolean): string | undefined => {
    const { unmount } = render(<PartBar handle={handle} label="Scoop" viewCube={viewCube} />);
    act(() => handle.current?.moveTo({ left: 900, right: 980, top: 540, bottom: 580 }));
    const { transform } = screen.getByRole('toolbar').style;
    unmount();
    return transform;
  };
  expect(at(false)).toBe('translate(940px, 528px)');
  expect(at(true)).toBe('translate(940px, 452px)');
  size.mockRestore();
  height.mockRestore();
});

it('holds still from a press on a size until the pointer goes elsewhere', () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  const numbers = <button type="button">Increase</button>;
  render(<PartBar handle={handle} label="Front wall" numbers={numbers} />);
  const moveTo = (top: number): string => {
    act(() => handle.current?.moveTo({ left: 100, right: 300, top, bottom: top + 100 }));
    return screen.getByRole('toolbar').style.transform;
  };
  const before = moveTo(200);
  const button = screen.getByRole('button', { name: 'Increase' });
  fireEvent.pointerDown(button);
  expect(moveTo(260)).toBe(before);
  fireEvent.pointerMove(button);
  fireEvent.pointerDown(button);
  expect(moveTo(280)).toBe(before);
  fireEvent.pointerMove(document.body);
  expect(screen.getByRole('toolbar').style.transform).not.toBe(before);
  width.mockRestore();
  height.mockRestore();
});

describe('beside a menu of the bar at the top, which stands at the end of the page', () => {
  const resized: (() => void)[] = [];
  const watched = new Set<Element>();
  let menu: HTMLElement;
  const at = (): string => screen.getByRole('toolbar').style.transform;
  const putMenu = (Left: number, Top: number, Height: number): void => {
    for (const [side, px] of Object.entries({ Width: 240, Height })) {
      Object.defineProperty(menu, `offset${side}`, { value: px, configurable: true });
    }
    Object.assign(menu.style, { left: `${Left}px`, top: `${Top}px` });
  };
  const openMenu = async (height: number, left = 750): Promise<void> => {
    putMenu(left, 48, height);
    await act(async () => document.body.append(menu));
    act(() => resized.forEach((tell) => tell()));
  };

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(tell: () => void) {
          resized.push(tell);
        }
        observe = (el: Element) => watched.add(el);
        unobserve = (el: Element) => watched.delete(el);
        disconnect = vi.fn();
      }
    );
    menu = document.createElement('div');
    menu.dataset.popover = '';
    menu.innerHTML = '<div data-at-right></div>';
  });
  afterEach(() => {
    menu.remove();
    resized.splice(0);
    watched.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('moves off it while it is open, and back', async () => {
    render(<PartBar handle={handle} label="Scoop" />);
    act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
    const place = at();
    await openMenu(236);
    expect(at()).toBe('translate(742px, 188px)');
    expect(watched).toContain(menu);
    await act(async () => menu.remove());
    expect(at()).toBe(place);
    expect(watched).not.toContain(menu);
  });

  it('follows one that opens elsewhere and is then moved to its button', async () => {
    render(<PartBar handle={handle} label="Scoop" />);
    act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
    await openMenu(236, 0);
    expect(at()).toBe('translate(800px, 188px)');
    await act(async () => putMenu(750, 48, 236));
    expect(at()).toBe('translate(742px, 188px)');
  });

  it('starts off one that is open already', async () => {
    await openMenu(236);
    render(<PartBar handle={handle} label="Scoop" />);
    act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
    expect(at()).toBe('translate(742px, 188px)');
  });

  it.each([
    ['is let go', () => fireEvent.mouseUp(document.body)],
    ['ends in another window', () => fireEvent.blur(window)],
  ])('stays in its place while a button is pressed, until that %s', async (_, end) => {
    vi.useFakeTimers();
    render(<PartBar handle={handle} label="Scoop" onEdit={vi.fn()} />);
    act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
    const place = at();
    await openMenu(236);
    const beside = at();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Edit' }));
    await act(async () => menu.remove());
    expect(at()).toBe(beside);
    end();
    expect(at()).toBe(beside);
    act(() => vi.runAllTimers());
    expect(at()).toBe(place);
    vi.useRealTimers();
  });

  it('takes no notice of any other pop-up', async () => {
    render(<PartBar handle={handle} label="Scoop" />);
    act(() => handle.current?.moveTo({ left: 700, right: 900, top: 200, bottom: 300 }));
    const place = at();
    menu.innerHTML = '';
    await openMenu(236);
    expect(at()).toBe(place);
  });
});

it('listens for the pointer no more once it is gone', () => {
  const numbers = <button type="button">Size</button>;
  const { unmount } = render(<PartBar {...{ handle, numbers }} label="Left padding" />);
  const button = screen.getByText('Size');
  const isHeard = (): boolean => {
    const target = vi.fn(() => button);
    window.dispatchEvent(
      Object.defineProperty(new Event('pointermove'), 'target', { get: target })
    );
    return target.mock.calls.length > 0;
  };
  expect(isHeard()).toBe(false);
  fireEvent.pointerDown(button);
  expect(isHeard()).toBe(true);
  unmount();
  expect(isHeard()).toBe(false);
});
