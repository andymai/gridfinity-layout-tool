import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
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

function chatAt(top: number, height: number) {
  const el = document.createElement('div');
  const state = { top, height };
  Object.defineProperty(el, 'clientHeight', { get: () => 400 });
  Object.defineProperty(el, 'scrollHeight', { get: () => state.height });
  Object.defineProperty(el, 'scrollTop', {
    get: () => state.top,
    set: (value: number) => {
      state.top = Math.min(value, state.height - 400);
    },
  });
  const first = [exchange(1, 'A long answer.')];
  const hook = renderHook(({ exchanges }) => useChatScroll(exchanges, 'chat'), {
    initialProps: { exchanges: first },
  });
  hook.result.current.scroller.current = el;
  return { state, first, ...hook };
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
});
