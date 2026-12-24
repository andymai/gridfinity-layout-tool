import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Exchange } from '@/agent/client/session';
import { reduceMotion } from '../utils/reduceMotion';

// Near the end, the panel follows a streaming answer; further up, it offers to jump there.
const NEAR_END_PX = 160;
// The room above a question that the panel holds at the top: the chat's own top padding.
const QUESTION_GAP_PX = 16;

/**
 * What the panel does when the chat gets taller. After a question it goes to
 * the end, but not past the question, so a tall answer starts in view.
 */
type Follow = 'question' | 'end' | 'none';

/** A card that waits for the maker's answer carries this, and the chat keeps it whole in view. */
export const KEEP_IN_VIEW = 'data-keep-in-view';
const ASKING_CARD = `:scope > article:last-of-type [${KEEP_IN_VIEW}]`;

interface Seen {
  top: number;
  height: number;
  view: number;
}

const nearEnd = (el: HTMLElement): boolean =>
  el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;

const seenOf = (el: HTMLElement): Seen => ({
  top: el.scrollTop,
  height: el.scrollHeight,
  view: el.clientHeight,
});

function questionTop(el: HTMLElement): number {
  const last = el.querySelector(':scope > article:last-of-type');
  // No box means no position to hold, so the chat goes to its end.
  if (!last || last.getClientRects().length === 0) return Infinity;
  const offset = last.getBoundingClientRect().top - el.getBoundingClientRect().top;
  return offset + el.scrollTop - QUESTION_GAP_PX;
}

/** The position nearest to `base` that shows the whole card, or the top of a card taller than the chat. */
function withCard(el: HTMLElement, card: Element | null, base: number): number {
  if (!card || card.getClientRects().length === 0) return base;
  const box = card.getBoundingClientRect();
  const origin = el.getBoundingClientRect().top - el.scrollTop;
  const top = box.top - origin - QUESTION_GAP_PX;
  const bottom = box.bottom - origin + QUESTION_GAP_PX;
  return Math.min(top, Math.max(base, bottom - el.clientHeight));
}

/** The buttons of a card are at its bottom, so a card that runs past the edge hides them. */
function cardCut(el: HTMLElement, card: Element | null): boolean {
  if (!card || card.getClientRects().length === 0) return false;
  return card.getBoundingClientRect().bottom > el.getBoundingClientRect().bottom + 1;
}

export interface ChatScroll {
  readonly scroller: RefObject<HTMLDivElement | null>;
  readonly atEnd: boolean;
  readonly onScroll: () => void;
  readonly jumpToLatest: () => void;
}

export function useChatScroll(exchanges: readonly Exchange[], chatKey: string): ChatScroll {
  const scroller = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  // React schedules a render for an equal value set just after a store render. One for each
  // streamed event adds up, and a burst in one task passes React's limit of 50 nested updates.
  const givenAtEnd = useRef(true);
  const showAtEnd = useCallback((next: boolean): void => {
    if (next === givenAtEnd.current) return;
    givenAtEnd.current = next;
    setAtEnd(next);
  }, []);
  const follow = useRef<Follow>('end');
  // The chat as the panel last left it. A different position now is the reader's own move.
  const seen = useRef<Seen | null>(null);
  const shownCard = useRef<Element | null>(null);

  const track = useCallback((el: HTMLElement): void => {
    const was = seen.current;
    if (!was) {
      if (!nearEnd(el)) follow.current = 'none';
      else if (follow.current === 'none') follow.current = 'end';
      return;
    }
    if (Math.abs(el.scrollTop - was.top) <= 1) return;
    if (was.top > el.scrollHeight - el.clientHeight + 1) {
      // The chat got shorter than the old position, so the browser moved the reader to the new end.
      if (follow.current === 'none') follow.current = 'end';
      return;
    }
    // The reader's own move, judged against the chat as it was: growth since then is not distance from the end.
    follow.current = was.height - el.scrollTop - was.view < NEAR_END_PX ? 'end' : 'none';
  }, []);

  const settle = useCallback(
    (el: HTMLElement): void => {
      track(el);
      const card = el.querySelector(ASKING_CARD);
      // A card that starts to ask needs an answer, so it brings the reader to it from any place.
      // Only the question mode holds it after that: a reader who goes to its end stays there.
      if (card && card !== shownCard.current) follow.current = 'question';
      shownCard.current = card;
      if (follow.current === 'question') {
        const end = el.scrollHeight - el.clientHeight;
        el.scrollTop = withCard(el, card, Math.min(end, questionTop(el)));
      } else if (follow.current === 'end') {
        el.scrollTop = el.scrollHeight;
      }
      seen.current = seenOf(el);
      showAtEnd(nearEnd(el) && !cardCut(el, card));
    },
    [track, showAtEnd]
  );

  // The end of an answer adds the action row or a notice, with no new text.
  const progress = exchanges
    .map(
      (e) =>
        `${e.text.length}:${e.steps.length}:${e.request?.state ?? ''}:${e.status}:${e.notice ?? ''}`
    )
    .join();
  const asked = useRef({ chatKey, count: exchanges.length });
  useEffect(() => {
    // In one chat, only a question that the maker sends makes the list longer.
    const sent = chatKey === asked.current.chatKey && exchanges.length > asked.current.count;
    asked.current = { chatKey, count: exchanges.length };
    const el = scroller.current;
    if (!el) return;
    if (sent) {
      follow.current = 'question';
      seen.current = seenOf(el);
    }
    settle(el);
  }, [progress, exchanges.length, chatKey, settle]);

  // A chat from the history, or the one that a reload brings back, shows its latest message.
  const shown = exchanges.length > 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    follow.current = 'end';
    seen.current = seenOf(el);
  }, [chatKey, shown]);

  // A question field that grows takes its height from the chat, and a card can
  // get taller with no new text, as when its preview lands.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => settle(el));
    observer.observe(el);
    for (const part of el.children) observer.observe(part);
    return () => observer.disconnect();
  }, [exchanges.length, chatKey, shown, settle]);

  return {
    scroller,
    atEnd,
    onScroll: () => {
      const el = scroller.current;
      if (!el) return;
      track(el);
      seen.current = seenOf(el);
      showAtEnd(nearEnd(el) && !cardCut(el, shownCard.current));
    },
    jumpToLatest: () => {
      scroller.current?.scrollTo({
        top: scroller.current.scrollHeight,
        behavior: reduceMotion() ? 'auto' : 'smooth',
      });
    },
  };
}
