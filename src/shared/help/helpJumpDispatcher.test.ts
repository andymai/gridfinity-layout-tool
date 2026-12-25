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

  it('returns false when the target never appears within timeout', async () => {
    vi.useFakeTimers();
    const promise = jumpToHelpTarget({ surface: 'never', controlId: 'missing' });
    await vi.advanceTimersByTimeAsync(2500);
    const ok = await promise;
    expect(ok).toBe(false);
  });
});
