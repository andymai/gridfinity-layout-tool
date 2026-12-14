import {
  SHOW_FOLD_ATTR,
  SHOW_KIND_ATTR,
  SHOW_LABEL_ATTR,
  revealControl,
  type ShowKind,
} from '@/design-system';
import {
  findFocusTarget,
  isFocusable,
  jumpToHelpTarget,
  pointAt,
  waitUntilShown,
} from '@/shared/help/helpJumpDispatcher';
import { findLabelTarget, normalLabel, type LabelTarget } from './labelTargets';

const RANK: Readonly<Record<ShowKind, number>> = { group: 0, row: 1, more: 2 };

// A stepper label shows its unit, as in "Grid shift (mm)", and the marker
// holds the label alone.
const UNIT = /\s*\((?:mm|%|°|u)\)$/u;

function namesOf(label: string): string[] {
  const names = [normalLabel(label), normalLabel(label.replace(UNIT, ''))];
  return [...new Set(names)].filter((name) => name !== '');
}

/**
 * A closed region hides the control until its fold opens it, so each closed
 * region on the way up must be a fold that answers a reveal.
 */
function canShow(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const closed = node.hasAttribute('inert') || node.hasAttribute('hidden');
    if (closed && !node.hasAttribute(SHOW_FOLD_ATTR)) return false;
  }
  // A style can hide a control too, such as the layout of another screen size.
  // jsdom has no checkVisibility.
  if (element.closest('[hidden]') !== null || !('checkVisibility' in element)) return true;
  return element.checkVisibility();
}

function rankOf(element: HTMLElement): number {
  const kind = element.getAttribute(SHOW_KIND_ATTR);
  return kind === 'group' || kind === 'row' || kind === 'more' ? RANK[kind] : RANK.row;
}

/**
 * The one control in the open tool that a label names, outside the Ask AI
 * panel. A header outranks a settings row, and a row outranks a fold. Two
 * matches at the top rank are ambiguous, so the label names none.
 */
export function findShownControl(label: string, root: ParentNode = document): HTMLElement | null {
  const names = namesOf(label);
  if (names.length === 0) return null;

  let best: HTMLElement[] = [];
  let bestRank = Number.POSITIVE_INFINITY;
  for (const element of root.querySelectorAll<HTMLElement>(`[${SHOW_LABEL_ATTR}]`)) {
    if (element.closest('#ask-ai-panel')) continue;
    if (!names.includes(normalLabel(element.getAttribute(SHOW_LABEL_ATTR) ?? ''))) continue;
    if (!canShow(element)) continue;
    const rank = rankOf(element);
    if (rank < bestRank) {
      best = [element];
      bestRank = rank;
    } else if (rank === bestRank) {
      best.push(element);
    }
  }
  // A field can wrap an input that has the same label: one control.
  const outer = best.filter((element) => !best.some((o) => o !== element && o.contains(element)));
  return outer.length === 1 ? (outer[0] ?? null) : null;
}

function focusOf(element: HTMLElement): HTMLElement {
  const label = element.querySelector('label[for]');
  const control = label instanceof HTMLLabelElement ? label.control : null;
  if (control instanceof HTMLElement && element.contains(control)) return control;
  const inside = findFocusTarget(element);
  if (inside === element ? isFocusable(element) : element.contains(inside)) return inside;
  // A label above its control, as FieldLabel draws it.
  const next = element.nextElementSibling;
  return next instanceof HTMLElement ? findFocusTarget(next) : inside;
}

/** Opens each fold around the control, then scrolls to it, focuses it and pulses it. */
export async function pointAtControl(element: HTMLElement): Promise<boolean> {
  revealControl(element);
  if (!(await waitUntilShown(element))) return false;
  pointAt(element, focusOf(element));
  return true;
}

/**
 * How a label shows its control: first a marked label in the open tool, which
 * lands on the row itself, then a help target of the tool by the text of its
 * key, which also knows the English names and the controls of a closed tab.
 */
export function controlFinder(
  targets: readonly LabelTarget[],
  textOf: (key: string) => readonly (string | undefined)[]
): (label: string) => (() => void) | null {
  return (label) => {
    const shown = findShownControl(label);
    if (shown) return () => void pointAtControl(shown);
    const target = findLabelTarget(label, targets, textOf);
    return target ? () => void jumpToHelpTarget(target) : null;
  };
}
