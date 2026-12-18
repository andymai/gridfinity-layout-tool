import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { act, renderHook } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import { useChatScroll } from './useChatScroll';

const exchange = (id: number, text: string): Exchange => ({
  id,
  question: 'Q?',
  page: 'app/layout',
  text,
  thinking: '',
  steps: [],
  plans: {},
  status: 'done',
  request: null,
  personal: false,
  notice: null,
  applied: false,
  traceId: '00000000-0000-4000-8000-000000000001',
  feedback: null,
  stored: true,
});

const resizes: { fit: () => void; seen: Element[] }[] = [];

function chatAt(top: number, height: number) {
  const el = document.createElement('div');
  const state = { top, height, question: null as number | null };
  const article = document.createElement('article');
  // The last exchange starts at `question` px into the chat.
  article.getBoundingClientRect = () => ({ top: (state.question ?? 0) - state.top }) as DOMRect;
  article.getClientRects = () => [article.getBoundingClientRect()] as unknown as DOMRectList;
  el.getBoundingClientRect = () => ({ top: 0, bottom: 400 }) as DOMRect;
  Object.defineProperty(el, 'clientHeight', { get: () => 400 });
  Object.defineProperty(el, 'scrollHeight', { get: () => state.height });
  Object.defineProperty(el, 'scrollTop', {
    get: () => state.top,
    set: (value: number) => {
      state.top = Math.min(value, state.height - 400);
    },
  });
  const first = [exchange(1, 'A long answer.')];
  const initialProps: { exchanges: Exchange[]; chatKey?: string } = { exchanges: first };
  const hook = renderHook(({ exchanges, chatKey = 'chat' }) => useChatScroll(exchanges, chatKey), {
    initialProps,
  });
  hook.result.current.scroller.current = el;
  const ask = (question: number): void => {
    state.question = question;
    el.append(article);
  };
  /** A card in the last exchange that asks for an answer, from `top` to `bottom` px into the chat. */
  const card = (top: number, bottom: number): HTMLElement => {
    const section = document.createElement('section');
    section.setAttribute('data-keep-in-view', '');
    section.getBoundingClientRect = () =>
      ({ top: top - state.top, bottom: bottom - state.top }) as DOMRect;
    section.getClientRects = () => [section.getBoundingClientRect()] as unknown as DOMRectList;
    article.append(section);
    return section;
  };
  return { state, first, el, article, ask, card, ...hook };
}

describe('useChatScroll', () => {
  it('shows a question that the maker sends from further up the chat', () => {
    const { state, first, rerender, result } = chatAt(500, 2000);
    state.height = 2100;
    rerender({ exchanges: [...first, exchange(2, '')] });
    expect(state.top).toBe(1700);
    expect(result.current.atEnd).toBe(true);
  });

  it('leaves a reader further up the chat in place while an answer grows', () => {
    const { state, rerender, result } = chatAt(500, 2000);
    state.height = 2100;
    rerender({ exchanges: [exchange(1, 'A long answer. It grows.')] });
    expect(state.top).toBe(500);
    expect(result.current.atEnd).toBe(false);
  });

  it('follows an answer that grows near the end of the chat', () => {
    const { state, rerender } = chatAt(1600, 2000);
    state.height = 2100;
    rerender({ exchanges: [exchange(1, 'A long answer. It grows.')] });
    expect(state.top).toBe(1700);
  });

  it('follows a reader at the end when one step makes the answer much taller', () => {
    const { state, rerender, result } = chatAt(1600, 2000);
    act(() => result.current.onScroll());
    state.height = 2500;
    rerender({ exchanges: [exchange(1, 'A long answer. Then a tall card.')] });
    expect(state.top).toBe(2100);
    expect(result.current.atEnd).toBe(true);
  });

  it('leaves a reader who moved up in place, also when the growth is small', () => {
    const { state, rerender, result } = chatAt(1600, 2000);
    act(() => result.current.onScroll());
    state.top = 1000;
    act(() => result.current.onScroll());
    state.height = 2050;
    rerender({ exchanges: [exchange(1, 'A long answer. More.')] });
    expect(state.top).toBe(1000);
    expect(result.current.atEnd).toBe(false);
  });

  it('keeps a new question in view when its answer gets taller than the panel', () => {
    const { state, first, ask, rerender, result } = chatAt(1600, 2000);
    act(() => result.current.onScroll());
    state.height = 2100;
    ask(2000);
    rerender({ exchanges: [...first, exchange(2, '')] });
    expect(state.top).toBe(1700);

    state.height = 3000;
    rerender({ exchanges: [...first, exchange(2, 'A long answer.')] });
    expect(state.top).toBe(1984);
    expect(result.current.atEnd).toBe(false);
  });

  it('follows the end again after the reader goes there in a tall answer', () => {
    const { state, first, ask, rerender, result } = chatAt(1600, 2000);
    act(() => result.current.onScroll());
    state.height = 3000;
    ask(2000);
    rerender({ exchanges: [...first, exchange(2, 'A long answer.')] });
    expect(state.top).toBe(1984);

    state.top = 2600;
    act(() => result.current.onScroll());
    state.height = 3200;
    rerender({ exchanges: [...first, exchange(2, 'A long answer. It grows.')] });
    expect(state.top).toBe(2800);
  });

  it('shows the end of a longer chat that opens, not its last question', () => {
    const { state, first, ask, rerender } = chatAt(1600, 2000);
    state.height = 3000;
    ask(2000);
    rerender({ exchanges: [...first, exchange(2, 'A long answer.')], chatKey: 'other' });
    expect(state.top).toBe(2600);
  });

  it('goes to the end when the last exchange has no box', () => {
    const { state, first, article, ask, rerender } = chatAt(1600, 2000);
    state.height = 3000;
    ask(2000);
    article.getClientRects = () => [] as unknown as DOMRectList;
    rerender({ exchanges: [...first, exchange(2, 'A long answer.')] });
    expect(state.top).toBe(2600);
  });

  describe('a card that asks for an answer', () => {
    const asked = () => {
      const chat = chatAt(1600, 2000);
      act(() => chat.result.current.onScroll());
      chat.state.height = 3000;
      chat.ask(2000);
      return chat;
    };

    it('shows the whole card where the question at the top would cut it', () => {
      const { state, first, card, rerender } = asked();
      card(2380, 2680);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      expect(state.top).toBe(2296);
    });

    it('holds the question at the top where the card fits below it', () => {
      const { state, first, card, rerender } = asked();
      card(2100, 2300);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      expect(state.top).toBe(1984);
    });

    it('starts a card that is taller than the chat at its top', () => {
      const { state, first, card, rerender } = asked();
      card(2100, 2700);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      expect(state.top).toBe(2084);
    });

    it('comes into view for a reader who is further up when it starts to ask', () => {
      const { state, first, card, rerender, result } = asked();
      rerender({ exchanges: [...first, exchange(2, 'An answer.')] });
      state.top = 500;
      act(() => result.current.onScroll());
      card(2380, 2680);
      rerender({ exchanges: [...first, exchange(2, 'An answer. Then a change.')] });
      expect(state.top).toBe(2296);
    });

    it('leaves a reader who moves away from it in place while it still asks', () => {
      const { state, first, card, rerender, result } = asked();
      card(2380, 2680);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      state.top = 900;
      act(() => result.current.onScroll());
      state.height = 3100;
      rerender({ exchanges: [...first, exchange(2, 'A change. More text.')] });
      expect(state.top).toBe(900);
    });

    it('comes into view for a reader at the end, from its top when it is taller than the chat', () => {
      const { state, first, card, rerender, result } = asked();
      rerender({ exchanges: [...first, exchange(2, 'An answer.')] });
      state.top = 2600;
      act(() => result.current.onScroll());
      card(2100, 2700);
      rerender({ exchanges: [...first, exchange(2, 'An answer. Then a change.')] });
      expect(state.top).toBe(2084);
    });

    it('leaves a reader who goes to the end of a tall card there while the card grows', () => {
      const { state, first, card, rerender, result } = asked();
      card(2100, 2700);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      state.top = 2600;
      act(() => result.current.onScroll());
      state.height = 3050;
      rerender({ exchanges: [...first, exchange(2, 'A change. Its preview.')] });
      expect(state.top).toBe(2650);
    });

    it('offers the way to the end while the bottom of the card is out of view', () => {
      const { state, first, card, rerender, result } = asked();
      state.height = 2600;
      card(2100, 2584);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      expect(state.top).toBe(2084);
      expect(result.current.atEnd).toBe(false);
      state.top = 2200;
      act(() => result.current.onScroll());
      expect(result.current.atEnd).toBe(true);
    });

    it('shows the end of the answer after the card closes', () => {
      const { state, first, card, rerender } = asked();
      const section = card(2380, 2680);
      rerender({ exchanges: [...first, exchange(2, 'A change.')] });
      section.remove();
      state.height = 2300;
      state.top = 1900;
      rerender({ exchanges: [...first, exchange(2, 'A change. Applied.')] });
      expect(state.top).toBe(1900);
    });
  });

  describe('a chat that gets shorter, as when a card closes after Apply', () => {
    it('follows the end again after the browser moves the reader to the new end', () => {
      const { state, rerender, result } = chatAt(1600, 2000);
      act(() => result.current.onScroll());
      state.height = 3000;
      rerender({ exchanges: [exchange(1, 'A long answer. Then a tall card.')] });
      expect(state.top).toBe(2600);

      state.height = 2000;
      state.top = 1600;
      rerender({ exchanges: [exchange(1, 'A long answer. Applied.')] });
      expect(state.top).toBe(1600);

      state.height = 2300;
      rerender({ exchanges: [exchange(1, 'A long answer. Applied. Then more text.')] });
      expect(state.top).toBe(1900);
      expect(result.current.atEnd).toBe(true);
    });

    it('keeps the question in view when the scroll event comes first', () => {
      const { state, first, ask, rerender, result } = chatAt(1600, 2000);
      act(() => result.current.onScroll());
      state.height = 3000;
      ask(2000);
      rerender({ exchanges: [...first, exchange(2, 'A long answer.')] });
      expect(state.top).toBe(1984);

      state.height = 2300;
      state.top = 1900;
      act(() => result.current.onScroll());
      state.height = 3000;
      rerender({ exchanges: [...first, exchange(2, 'A long answer. It grows.')] });
      expect(state.top).toBe(1984);
    });

    it('follows a reader from further up whom the shorter chat leaves at its end', () => {
      const { state, rerender, result } = chatAt(1600, 3000);
      act(() => result.current.onScroll());
      state.top = 1000;
      act(() => result.current.onScroll());

      state.height = 1200;
      state.top = 800;
      rerender({ exchanges: [exchange(1, 'A long answer. Applied.')] });
      state.height = 1500;
      rerender({ exchanges: [exchange(1, 'A long answer. Applied. Then more text.')] });
      expect(state.top).toBe(1100);
    });
  });

  describe('growth with no new text', () => {
    beforeEach(() => {
      resizes.length = 0;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly entry: { fit: () => void; seen: Element[] };
          constructor(fit: () => void) {
            this.entry = { fit, seen: [] };
            resizes.push(this.entry);
          }
          observe(el: Element): void {
            this.entry.seen.push(el);
          }
          disconnect(): void {
            resizes.splice(resizes.indexOf(this.entry), 1);
          }
        }
      );
    });

    afterEach(() => vi.unstubAllGlobals());

    function mounted(top: number, height: number) {
      const el = document.createElement('div');
      const article = document.createElement('article');
      el.append(article);
      const state = { top, height };
      Object.defineProperty(el, 'clientHeight', { get: () => 400 });
      Object.defineProperty(el, 'scrollHeight', { get: () => state.height });
      Object.defineProperty(el, 'scrollTop', {
        get: () => state.top,
        set: (value: number) => {
          state.top = Math.min(value, state.height - 400);
        },
      });
      const first = [exchange(1, 'An answer with a card.')];
      const hook = renderHook(
        ({ exchanges }) => {
          const chat = useChatScroll(exchanges, 'chat');
          // The element is there before the effects, as in the panel.
          chat.scroller.current ??= el;
          return chat;
        },
        { initialProps: { exchanges: first } }
      );
      return { state, el, article, first, ...hook };
    }

    it('watches each part of the chat', () => {
      const { el, article } = mounted(1600, 2000);
      const seen = resizes.flatMap((entry) => entry.seen);
      expect(seen).toContain(el);
      expect(seen).toContain(article);
    });

    it('follows a card that gets taller after its answer ended', () => {
      const { state, result } = mounted(1600, 2000);
      state.height = 2134;
      act(() => resizes.forEach((entry) => entry.fit()));
      expect(state.top).toBe(1734);
      expect(result.current.atEnd).toBe(true);
    });

    it('leaves a reader further up in place when a card gets taller', () => {
      const { state, result } = mounted(1600, 2000);
      state.top = 900;
      act(() => result.current.onScroll());
      state.height = 2134;
      act(() => resizes.forEach((entry) => entry.fit()));
      expect(state.top).toBe(900);
    });
  });

  describe('an answer that streams in while the page is busy', () => {
    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    let previous: boolean | undefined;
    let root: Root | null = null;

    // act() renders a burst at once, so these tests schedule as the browser does.
    beforeEach(() => {
      previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    });

    afterEach(() => {
      root?.unmount();
      root = null;
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
    });

    it('takes each event of a burst in one task without a React update loop', async () => {
      let exchanges = [exchange(1, '')];
      const listeners = new Set<() => void>();
      const subscribe = (listener: () => void): (() => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      function Chat() {
        const shown = useSyncExternalStore(subscribe, () => exchanges);
        return createElement('div', { ref: useChatScroll(shown, 'chat').scroller });
      }
      root = createRoot(document.createElement('div'));
      root.render(createElement(Chat));
      // The store subscription comes in a passive effect, after the first render.
      while (listeners.size === 0) await new Promise((settled) => setTimeout(settled, 0));

      // The events of a stream that waited for a busy page run in one task, one store change each.
      for (let at = 1; at <= 80; at++) {
        exchanges = [exchange(1, 'x'.repeat(at))];
        expect(() => listeners.forEach((listener) => listener())).not.toThrow();
        await Promise.resolve();
      }
    });
  });
});
