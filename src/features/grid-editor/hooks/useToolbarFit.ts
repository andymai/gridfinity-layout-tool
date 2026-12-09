import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

const GROUP_GAP_PX = 16;

interface Fit {
  readonly key: string;
  readonly room: number;
  readonly needs: number;
}

const px = (value: string): number => parseFloat(value) || 0;

/**
 * `remeasure` is the wide layout for one measure of a toolbar that was narrow.
 * The browser never paints it. A control of the narrow layout that can hold the
 * focus must stay in the DOM through it, out of the flow.
 */
export type ToolbarFit = 'wide' | 'narrow' | 'remeasure';

/**
 * Which layout a toolbar shows: `narrow` when it has no room for its wide one.
 *
 * The toolbar marks its narrow layout with `data-narrow`, and in its wide
 * layout each direct child keeps its natural width (no shrink, no wrap). The
 * width that the wide layout needs can be read only while that layout is in the
 * DOM, so the last measure stays while the toolbar is narrow. `contentKey` must
 * change with each thing that changes that width. A new key renders the wide
 * layout for one measure, and the layout effect decides before the browser
 * paints.
 */
export function useToolbarFit(
  toolbarRef: RefObject<HTMLElement | null>,
  contentKey: string
): ToolbarFit {
  const [fit, setFit] = useState<Fit>({ key: contentKey, room: 0, needs: 0 });

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const groups = Array.from(toolbar.children);
    const measure = (): void => {
      const style = getComputedStyle(toolbar);
      const room = toolbar.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
      const wide = toolbar.dataset.narrow === undefined;
      const natural = groups.reduce((sum, group) => sum + group.getBoundingClientRect().width, 0);
      setFit((prior) => {
        const needs = wide ? Math.ceil(natural) + GROUP_GAP_PX : prior.needs;
        const same = prior.key === contentKey && prior.room === room && prior.needs === needs;
        return same ? prior : { key: contentKey, room, needs };
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    for (const group of groups) observer.observe(group);
    return () => observer.disconnect();
  }, [toolbarRef, contentKey]);

  const narrow = fit.room > 0 && fit.room < fit.needs;
  if (fit.key !== contentKey) return narrow ? 'remeasure' : 'wide';
  return narrow ? 'narrow' : 'wide';
}
