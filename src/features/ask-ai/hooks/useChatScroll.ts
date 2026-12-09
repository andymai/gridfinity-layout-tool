import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Exchange } from '@/agent/client/session';

// Near the end, the panel follows a streaming answer; further up, it offers to jump there.
const NEAR_END_PX = 160;

const reduceMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const nearEnd = (el: HTMLElement): boolean =>
  el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;

export interface ChatScroll {
  readonly scroller: RefObject<HTMLDivElement | null>;
  readonly atEnd: boolean;
  readonly onScroll: () => void;
  readonly jumpToLatest: () => void;
}

export function useChatScroll(exchanges: readonly Exchange[], chatKey: string): ChatScroll {
  const scroller = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  // The end of an answer adds the action row or a notice, with no new text.
  const progress = exchanges
    .map(
      (e) =>
        `${e.text.length}:${e.steps.length}:${e.request?.state ?? ''}:${e.status}:${e.notice ?? ''}`
    )
    .join();
  const asked = useRef(exchanges.length);
  useEffect(() => {
    // The maker's own question shows, also from further up the chat.
    const sent = exchanges.length > asked.current;
    asked.current = exchanges.length;
    const el = scroller.current;
    if (!el) return;
    if (sent || nearEnd(el)) el.scrollTop = el.scrollHeight;
    setAtEnd(nearEnd(el));
  }, [progress, exchanges.length]);
  // A chat from the history, or the one that a reload brings back, shows its latest message.
  const shown = exchanges.length > 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatKey, shown]);
  // A question field that grows takes its height from the chat.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const wasNearEnd = el.scrollHeight - el.scrollTop - height < NEAR_END_PX;
      height = el.clientHeight;
      if (wasNearEnd) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return {
    scroller,
    atEnd,
    onScroll: () => {
      if (scroller.current) setAtEnd(nearEnd(scroller.current));
    },
    jumpToLatest: () => {
      scroller.current?.scrollTo({
        top: scroller.current.scrollHeight,
        behavior: reduceMotion() ? 'auto' : 'smooth',
      });
    },
  };
}
