import type { HTMLAttributes, PointerEvent } from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { HELP_TARGET_ATTR } from '@/shared/help/helpJumpDispatcher';
import { useFeatureFlag } from './useFeatureFlag';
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

type PointerHandlers = Pick<HTMLAttributes<HTMLElement>, 'onPointerOver' | 'onPointerLeave'>;

/**
 * Says which settings of a panel the mouse rests on, by their help targets, from
 * the control out to its section. Goes on the element round the panel.
 */
export function usePointedSettings(onPoint: (path: readonly string[]) => void): PointerHandlers {
  const isOn = useFeatureFlag('model_editing');
  const point = useLatestRef(onPoint);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef('');
  const said = useRef('');

  const say = useCallback(
    (path: readonly string[]): void => {
      if (path.join() === said.current) return;
      said.current = path.join();
      point.current(path);
    },
    [point]
  );
  const leave = useCallback((): void => {
    clearTimeout(timer.current);
    next.current = '';
    say(NOWHERE);
  }, [say]);
  useEffect(() => leave, [leave, isOn]);

  if (!isOn) return {};
  return {
    onPointerOver: ({ target, currentTarget, pointerType }: PointerEvent): void => {
      if (pointerType === 'touch') return;
      const path = pathOf(target, currentTarget);
      if (path.join() === next.current) return;
      next.current = path.join();
      clearTimeout(timer.current);
      timer.current = setTimeout(() => say(path), REST_MS);
    },
    onPointerLeave: leave,
  };
}
