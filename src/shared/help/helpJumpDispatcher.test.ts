import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  jumpToHelpTarget,
  markJumpReady,
  whenJumpReady,
  helpJumpEventName,
  HELP_FOCUS_ATTR,
  HELP_JUMP_ANY_EVENT,
  HELP_TARGET_ATTR,
} from './helpJumpDispatcher';

function clearBody(): void {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
}

describe('helpJumpDispatcher', () => {
  beforeEach(() => {
    clearBody();
    // jsdom does not implement scrollIntoView; stub it on the prototype.
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds surface event names with the expected prefix', () => {
    expect(helpJumpEventName('sidebar:physical-units')).toBe('help-jump:sidebar:physical-units');
  });

  it('takes the first control of a section over the marked one of a target inside it', async () => {
    document.body.innerHTML = `
      <section ${HELP_TARGET_ATTR}="outer">
        <button id="first"></button>
        <div ${HELP_TARGET_ATTR}="inner"><button></button><input ${HELP_FOCUS_ATTR} id="size" /></div>
      </section>`;
    await jumpToHelpTarget({ surface: 'binDesigner', controlId: 'outer' });
    expect(document.activeElement?.id).toBe('first');
    await jumpToHelpTarget({ surface: 'binDesigner', controlId: 'inner' });
    expect(document.activeElement?.id).toBe('size');
  });

  it('leaves out a control that is a target of its own in a target inside the section', async () => {
    document.body.innerHTML = `
      <div data-help-target="section">
        <button id="first">First</button>
        <div data-help-target="sizes"><input data-help-target="size-1" data-help-focus="" /></div>
      </div>`;
    await jumpToHelpTarget({ surface: 'binDesigner', controlId: 'section' });
    expect(document.activeElement?.id).toBe('first');
    await jumpToHelpTarget({ surface: 'binDesigner', controlId: 'sizes' });
    expect(document.activeElement).toBeInstanceOf(HTMLInputElement);
  });

  it('fires the surface-open event before searching for the control', async () => {
    const handler = vi.fn();
    window.addEventListener('help-jump:sidebar:grid-size', handler);

    const button = document.createElement('button');
    button.setAttribute(HELP_TARGET_ATTR, 'half-bin-mode');
    document.body.appendChild(button);

    const ok = await jumpToHelpTarget({
      surface: 'sidebar:grid-size',
      controlId: 'half-bin-mode',
    });

    window.removeEventListener('help-jump:sidebar:grid-size', handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(ok).toBe(true);
  });

  it('brings a control into view without the keyboard, and without motion where that is off', async () => {
    const reduced = vi
      .spyOn(window, 'matchMedia')
      .mockReturnValue({ matches: true } as MediaQueryList);
    const button = document.createElement('button');
    button.setAttribute(HELP_TARGET_ATTR, 'half-bin-mode');
    document.body.appendChild(button);
    const target = { surface: 'sidebar:grid-size', controlId: 'half-bin-mode' } as const;

    expect(await jumpToHelpTarget(target, { focus: false })).toBe(true);
    expect(button.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    expect(document.activeElement).not.toBe(button);
    reduced.mockRestore();
  });

  it("heeds the app's own Reduce motion", async () => {
    document.documentElement.dataset.reduceMotion = 'true';
    const button = document.createElement('button');
    button.setAttribute(HELP_TARGET_ATTR, 'half-bin-mode');
    document.body.appendChild(button);
    await jumpToHelpTarget({ surface: 'sidebar:grid-size', controlId: 'half-bin-mode' });
    expect(button.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    delete document.documentElement.dataset.reduceMotion;
  });

  it('drops a jump that is called off while its control is on the way', async () => {
    const button = document.createElement('button');
    button.setAttribute(HELP_TARGET_ATTR, 'half-bin-mode');
    const waiting = new AbortController();
    const landed = jumpToHelpTarget(
      { surface: 'sidebar:grid-size', controlId: 'half-bin-mode' },
      { signal: waiting.signal }
    );
    waiting.abort();
    document.body.appendChild(button);
    expect(await landed).toBe(false);
    expect(button.scrollIntoView).not.toHaveBeenCalled();
  });

  it('focuses a focusable descendant when the marker wraps the control', async () => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(HELP_TARGET_ATTR, 'print-bed-size');
    const input = document.createElement('input');
    input.type = 'number';
    wrapper.appendChild(input);
    document.body.appendChild(wrapper);

    await jumpToHelpTarget({
      surface: 'sidebar:physical-units',
      controlId: 'print-bed-size',
    });

    expect(document.activeElement).toBe(input);
    expect(wrapper.classList.contains('help-target-pulse')).toBe(true);
  });

  it('focuses the marked control over an earlier focusable one', async () => {
    const row = document.createElement('div');
    row.setAttribute(HELP_TARGET_ATTR, 'half-bin-mode');
    row.scrollIntoView = vi.fn();
    const infoDot = document.createElement('button');
    const toggle = document.createElement('button');
    toggle.setAttribute(HELP_FOCUS_ATTR, '');
    row.append(infoDot, toggle);
    document.body.appendChild(row);

    await jumpToHelpTarget({ surface: 'sidebar:grid', controlId: 'half-bin-mode' });

    expect(document.activeElement).toBe(toggle);
    expect(row.classList.contains('help-target-pulse')).toBe(true);
  });

  it('focuses the target control and applies the pulse class', async () => {
    const button = document.createElement('button');
    button.setAttribute(HELP_TARGET_ATTR, 'print-bed-size');
    button.scrollIntoView = vi.fn();
    document.body.appendChild(button);

    await jumpToHelpTarget({
      surface: 'sidebar:physical-units',
      controlId: 'print-bed-size',
    });

    expect(document.activeElement).toBe(button);
    expect(button.classList.contains('help-target-pulse')).toBe(true);
    expect(button.scrollIntoView).toHaveBeenCalled();
  });

  it('waits for late-mounted elements via MutationObserver', async () => {
    const surface = helpJumpEventName('sidebar:late');
    window.addEventListener(surface, () => {
      setTimeout(() => {
        const el = document.createElement('div');
        el.setAttribute(HELP_TARGET_ATTR, 'late-mount');
        el.scrollIntoView = vi.fn();
        document.body.appendChild(el);
      }, 5);
    });

    const ok = await jumpToHelpTarget({ surface: 'sidebar:late', controlId: 'late-mount' });
    expect(ok).toBe(true);
    expect(document.querySelector(`[${HELP_TARGET_ATTR}="late-mount"]`)).not.toBeNull();
  });

  function behindRail(controlId: string): { part: HTMLElement; control: HTMLElement } {
    const part = document.createElement('div');
    part.hidden = true;
    const control = document.createElement('button');
    control.setAttribute(HELP_TARGET_ATTR, controlId);
    part.appendChild(control);
    document.body.appendChild(part);
    return { part, control };
  }

  it('waits for a target in a hidden part, such as a panel behind its rail, to show', async () => {
    const { part, control } = behindRail('behind-rail');
    window.addEventListener(
      HELP_JUMP_ANY_EVENT,
      () => {
        setTimeout(() => {
          part.hidden = false;
        }, 5);
      },
      { once: true }
    );
    const jump = jumpToHelpTarget({ surface: 'panel', controlId: 'behind-rail' });
    expect(document.activeElement).not.toBe(control);
    expect(await jump).toBe(true);
    expect(document.activeElement).toBe(control);
  });

  it('returns false for a target that stays hidden', async () => {
    vi.useFakeTimers();
    behindRail('stays-hidden');
    const promise = jumpToHelpTarget({ surface: 'panel', controlId: 'stays-hidden' });
    await vi.advanceTimersByTimeAsync(2500);
    expect(await promise).toBe(false);
  });

  it('waits until a tool marks its jump listeners ready, and gives up after the timeout', async () => {
    vi.useFakeTimers();
    let ready = null as boolean | null;
    void whenJumpReady('designer', 1000).then((value) => {
      ready = value;
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(ready).toBeNull();

    const stop = markJumpReady('designer');
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toBe(true);
    await expect(whenJumpReady('designer', 1000)).resolves.toBe(true);

    stop();
    const late = whenJumpReady('designer', 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(late).resolves.toBe(false);
  });

  describe('in a panel that scrolls', () => {
    const place = (el: HTMLElement, top: number, height: number): void => {
      el.getBoundingClientRect = () => new DOMRect(0, top, 300, height);
    };
    /** A panel from 100 to 600, with 40 of it under a stuck heading. */
    const scrollFor = async (top: number, height: number) => {
      const panel = document.createElement('div');
      panel.style.overflowY = 'auto';
      place(panel, 100, 500);
      const section = document.createElement('div');
      section.setAttribute(HELP_TARGET_ATTR, 'section');
      section.style.scrollMarginTop = '40px';
      place(section, top, height);
      panel.append(section);
      document.body.append(panel);
      await jumpToHelpTarget({ surface: 'panel', controlId: 'section' }, { focus: false });
      expect(section).toHaveClass('help-target-pulse');
      return vi.mocked(section.scrollIntoView).mock.lastCall?.[0];
    };

    it.each([
      ['shows', 140, 460],
      ['is taller than the panel and starts at its top', 140, 900],
    ])('leaves it still for a control that %s', async (_, top, height) => {
      expect(await scrollFor(top, height)).toBeUndefined();
    });

    it.each([
      ['is under the heading', 130, 80, 'center'],
      ['is cut off at the end', 560, 80, 'center'],
      ['is taller than the panel and starts halfway down it', 300, 900, 'start'],
      ['is taller than the panel and starts above it', -300, 900, 'start'],
    ])('scrolls it for a control that %s', async (_, top, height, block) => {
      expect(await scrollFor(top, height)).toMatchObject({ block });
    });
  });

  describe('the mark on the control', () => {
    const LIT = 'help-target-lit';
    const target = { surface: 'panel', controlId: 'row' } as const;
    const box = { top: 100, height: 40 };
    let shown: boolean;

    const addRow = (inner = '<button id="control"></button>'): HTMLElement => {
      const row = document.createElement('div');
      row.setAttribute(HELP_TARGET_ATTR, 'row');
      row.innerHTML = inner;
      row.getBoundingClientRect = () => new DOMRect(20, box.top, 260, box.height);
      row.checkVisibility = () => shown;
      document.body.append(row);
      return row;
    };

    beforeEach(() => {
      vi.useFakeTimers();
      shown = true;
      box.top = 100;
    });

    it('shows for 2.5 seconds', async () => {
      const row = addRow();
      await jumpToHelpTarget(target);
      expect(row).not.toHaveClass(LIT);
      await vi.advanceTimersByTimeAsync(100);
      expect(row).toHaveClass(LIT);
      await vi.advanceTimersByTimeAsync(2300);
      expect(row).toHaveClass(LIT);
      await vi.advanceTimersByTimeAsync(200);
      expect(row).not.toHaveClass(LIT);
      expect(row).not.toHaveClass('help-target-pulse');
    });

    it('starts its time once the page shows the control, and takes the focus then', async () => {
      shown = false;
      const row = addRow();
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(3000);
      expect(row).not.toHaveClass(LIT);
      expect(row.scrollIntoView).not.toHaveBeenCalled();

      box.top = 2000;
      shown = true;
      await vi.advanceTimersByTimeAsync(50);
      expect(row.scrollIntoView).toHaveBeenCalledOnce();
      expect(document.activeElement?.id).toBe('control');
      box.top = 100;
      await vi.advanceTimersByTimeAsync(2400);
      expect(row).toHaveClass(LIT);
      await vi.advanceTimersByTimeAsync(300);
      expect(row).not.toHaveClass(LIT);
    });

    it('waits for the scroll to end', async () => {
      box.top = 2000;
      const row = addRow();
      await jumpToHelpTarget(target);
      for (; box.top > 100; box.top -= 100) await vi.advanceTimersByTimeAsync(20);
      expect(row).not.toHaveClass(LIT);
      await vi.advanceTimersByTimeAsync(100);
      expect(row).toHaveClass(LIT);
    });

    it('still shows on a control that the scroll cannot bring to its place', async () => {
      box.top = window.innerHeight - 10;
      const row = addRow();
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(400);
      expect(row).toHaveClass(LIT);
    });

    it('starts again on a second jump, for the whole time', async () => {
      const row = addRow();
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(2000);
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(2400);
      expect(row).toHaveClass(LIT);
    });

    it('goes to the control that a loading page puts in the place of the first', async () => {
      shown = false;
      const first = addRow();
      await jumpToHelpTarget(target);
      first.remove();
      shown = true;
      const second = addRow();
      await vi.advanceTimersByTimeAsync(100);
      expect(second).toHaveClass(LIT);
      expect(second).toContainElement(document.activeElement as HTMLElement);
    });

    it('takes back the focus that the page dropped, but not from another control', async () => {
      const row = addRow();
      await jumpToHelpTarget(target);
      (document.activeElement as HTMLElement).blur();
      await vi.advanceTimersByTimeAsync(100);
      expect(document.activeElement?.id).toBe('control');

      const other = document.createElement('input');
      document.body.append(other);
      await jumpToHelpTarget(target);
      other.focus();
      await vi.advanceTimersByTimeAsync(100);
      expect(row).toHaveClass(LIT);
      expect(other).toHaveFocus();
    });

    it.each([
      ['a disabled control', `<button disabled ${HELP_FOCUS_ATTR}></button>`],
      ['no control', '<span></span>'],
    ])('gives the focus to a row with %s, until it moves on', async (_, inner) => {
      const row = addRow(inner);
      await jumpToHelpTarget(target);
      expect(row).toHaveFocus();
      row.blur();
      expect(row).not.toHaveAttribute('tabindex');
    });

    it('gives the focus to the row of a disabled control that is the target itself', async () => {
      document.body.innerHTML = `<div id="around"><button disabled ${HELP_TARGET_ATTR}="row"></button></div>`;
      await jumpToHelpTarget(target);
      expect(document.activeElement?.id).toBe('around');
    });

    it('leaves the focus alone for a jump that does not take it', async () => {
      addRow();
      await jumpToHelpTarget(target, { focus: false });
      await vi.advanceTimersByTimeAsync(100);
      expect(document.activeElement).toBe(document.body);
    });

    it.each([
      ['an edge of the panel', 17, 0, '3px'],
      ['the start of a fold', 0, 100, '0px'],
    ])('keeps the ring inside %s', async (_, left, top, room) => {
      const panel = document.createElement('div');
      panel.style.overflow = 'hidden';
      panel.getBoundingClientRect = () => new DOMRect(left, top, 400, 600);
      Object.defineProperty(panel, 'clientWidth', { value: 400 });
      Object.defineProperty(panel, 'scrollHeight', { value: 600 });
      const row = addRow();
      panel.append(row);
      document.body.append(panel);
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(400);
      expect(row.style.getPropertyValue('--tint-room')).toBe(room);
    });

    it.each([
      ['visible top', 98, 600, {}, '2px'],
      ['visible end', 0, 143, {}, '3px'],
      ['stuck heading', 55, 600, { scrollMarginTop: '40px' }, '5px'],
      ['headings stuck at the end', 0, 200, { scrollMarginBottom: '56px' }, '4px'],
    ])('keeps the ring inside the %s of a scrolled panel', async (_, top, height, margin, room) => {
      const panel = document.createElement('div');
      panel.style.overflowY = 'auto';
      panel.getBoundingClientRect = () => new DOMRect(0, top, 400, height);
      Object.defineProperties(panel, {
        clientWidth: { value: 400 },
        clientHeight: { value: height },
        scrollHeight: { value: 5000 },
        scrollTop: { value: 1200 },
      });
      const row = addRow();
      Object.assign(row.style, margin);
      panel.append(row);
      document.body.append(panel);
      await jumpToHelpTarget(target);
      await vi.advanceTimersByTimeAsync(400);
      expect(row.style.getPropertyValue('--tint-room')).toBe(room);
    });
  });

  it('returns false when the target never appears within timeout', async () => {
    vi.useFakeTimers();
    const promise = jumpToHelpTarget({ surface: 'never', controlId: 'missing' });
    await vi.advanceTimersByTimeAsync(2500);
    const ok = await promise;
    expect(ok).toBe(false);
  });
});
