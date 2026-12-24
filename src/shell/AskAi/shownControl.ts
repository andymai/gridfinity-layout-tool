import {
  SHOW_FOLD_ATTR,
  SHOW_KIND_ATTR,
  SHOW_LABEL_ATTR,
  revealControl,
  type ShowKind,
} from '@/design-system';
import type { HelpRoute } from '@/shared/help/helpEntry';
import {
  findFocusTarget,
  isAside,
  isFocusable,
  jumpToHelpTarget,
  pointAt,
  waitUntilShown,
  whenJumpReady,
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
  const own = inside === element ? isFocusable(element) : element.contains(inside);
  if (own && !isAside(inside)) return inside;
  // A label above its control, as FieldLabel draws it.
  const next = element.nextElementSibling;
  return next instanceof HTMLElement ? findFocusTarget(next) : inside;
}

export async function pointAtControl(element: HTMLElement): Promise<boolean> {
  revealControl(element);
  if (!(await waitUntilShown(element))) return false;
  pointAt(element, focusOf(element));
  return true;
}

/** The help targets of the tools that are not open, and the way to open one. */
export interface OtherTools {
  readonly tools: readonly { readonly tool: HelpRoute; readonly targets: readonly LabelTarget[] }[];
  readonly open: (tool: HelpRoute) => Promise<unknown>;
}

function targetElsewhere(
  label: string,
  others: OtherTools,
  textOf: (key: string) => readonly (string | undefined)[]
): OtherTools['tools'][number] | null {
  const found = others.tools.filter(({ targets }) => findLabelTarget(label, targets, textOf));
  return found.length === 1 ? (found[0] ?? null) : null;
}

/** A jump into another tool that waits for that tool's panel. */
interface PendingJump {
  readonly tool: string;
  landed: boolean;
}

let pending: PendingJump | null = null;

/**
 * Ends a jump that waits, once its tool opened and the reader left it again,
 * for another tool or for a page with no tool (null). The jump's own
 * navigation can pass another tool on its way.
 */
export function noteOpenTool(tool: string | null): void {
  if (pending === null) return;
  if (tool === pending.tool) pending.landed = true;
  else if (pending.landed) pending = null;
}

async function jumpInto(
  label: string,
  { tool, targets }: OtherTools['tools'][number],
  others: OtherTools,
  textOf: (key: string) => readonly (string | undefined)[]
): Promise<void> {
  const jump: PendingJump = { tool, landed: false };
  pending = jump;
  await others.open(tool);
  if (pending !== jump || !(await whenJumpReady(tool)) || pending !== jump) return;
  pending = null;
  // The tool shows now, so its own panel decides whether the control is there.
  const shown = findShownControl(label);
  if (shown) {
    await pointAtControl(shown);
    return;
  }
  const target = findLabelTarget(label, targets, textOf);
  if (target) await jumpToHelpTarget(target);
}

/**
 * How a label shows its control: first a marked label in the open tool, which
 * lands on the row itself, then a help target of the tool by the text of its
 * key, which also knows the English names and the controls of a closed tab.
 * Last, a target that one other tool holds opens that tool first. Each click
 * ends a jump that still waits for its tool.
 */
export function controlFinder(
  targets: readonly LabelTarget[],
  textOf: (key: string) => readonly (string | undefined)[],
  others?: OtherTools
): (label: string) => (() => void) | null {
  const claim = (go: () => Promise<unknown>) => (): void => {
    pending = null;
    void go();
  };
  return (label) => {
    const shown = findShownControl(label);
    if (shown) return claim(() => pointAtControl(shown));
    const target = findLabelTarget(label, targets, textOf);
    if (target) return claim(() => jumpToHelpTarget(target));
    const away = others ? targetElsewhere(label, others, textOf) : null;
    return away && others ? claim(() => jumpInto(label, away, others, textOf)) : null;
  };
}
