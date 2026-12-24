import type { PointerEvent } from 'react';
import { useEffect, useRef } from 'react';
import { HELP_TARGET_ATTR } from '@/shared/help/helpJumpDispatcher';
import { useLatestRef } from './useLatestRef';

/** So that a pointer on its way across the panel lights up nothing. */
const REST_MS = 90;
const NOWHERE: readonly string[] = [];

function pathOf(target: EventTarget, panel: Element): readonly string[] {
  const path: string[] = [];
  let el = target instanceof Element && panel.contains(target) ? target : null;
  while (el && el !== panel) {
    const id = el.getAttribute(HELP_TARGET_ATTR);
    if (id) path.push(id);
    el = el.parentElement;
  }
  return path;
}

/**
 * Says which settings of a panel the mouse rests on, by their help targets, from
 * the control out to its section. Goes on the element round the panel.
 */
export function usePointedSettings(onPoint: (path: readonly string[]) => void) {
  const point = useLatestRef(onPoint);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef('');

  const say = (path: readonly string[], afterMs: number): void => {
    if (path.join() === next.current) return;
    next.current = path.join();
    clearTimeout(timer.current);
    if (afterMs === 0) point.current(path);
    else timer.current = setTimeout(() => point.current(path), afterMs);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (next.current !== '') point.current(NOWHERE);
    },
    [point]
  );

  return {
    onPointerOver: ({ target, currentTarget, pointerType }: PointerEvent): void => {
      if (pointerType !== 'touch') say(pathOf(target, currentTarget), REST_MS);
    },
    onPointerLeave: (): void => say(NOWHERE, 0),
  };
}
