import {
  PHOTO_SCAN_LIMITS,
  POCKET_OPTIONS,
  SCAN_TRACE_REF,
  newKnifeSlot,
  newPathPocket,
  newPocket,
} from '@/agent/contract';
import type { NewKnifeSlot, NewPathPocket, NewPocket, PocketOption } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { TracedOutline } from '../changes/pocketOutline';

export type { TracedOutline } from '../changes/pocketOutline';

type Settings = Record<string, unknown>;

/** What the editor needs to make a pocket hold the tool of a trace. */
export interface TraceFit {
  readonly slackMm: number;
}

/** A bin that holds what a change adds, which this tool does not resize to. */
export interface Grow {
  readonly kind: 'grow';
  /** The bin size in grid units, and the height in height units, that it needs. */
  readonly size: { readonly width: number; readonly depth: number } | null;
  readonly height: number | null;
  /** The fill keeps its height from the floor, so a taller bin alone does not deepen it. */
  readonly fillHeld: boolean;
  /** How far under the rim the fill's top sits now, in mm. */
  readonly topOffset: number;
}

/** Why `new.<n>` adds no pocket: a reason, or the bin that would hold it. */
export type NewPocketRefusal = string | Grow;

/** The editor's steps that place a new pocket. */
export interface NewPocketRules {
  /** Null when the app holds no outline with that id. A tool that keeps no traces leaves the rule out. */
  tracedOutline?(trace: string): TracedOutline | null;
  /** The design with a new pocket on top of the others, as the editor places one. */
  add(params: Settings, pocket: NewPocket | NewKnifeSlot, id: string): Settings;
  /** The floor inside the walls and the fill above it, in mm. */
  floor(params: Settings): {
    readonly width: number;
    readonly depth: number;
    readonly fillMm: number;
  };
  /**
   * The lowest height whose fill holds a pocket `cutMm` deep, with the fill's
   * top kept where it is, as propose_design_changes writes it; height null when none does.
   */
  heightFor(params: Settings, cutMm: number): Grow;
  /**
   * The same for a pocket with its own outline, or why the builder would not cut that outline.
   * With `traced`, the outline is the edge of a tool, so the pocket starts with the fit of a scan.
   */
  addPath(
    params: Settings,
    pocket: NewPathPocket,
    id: string,
    traced?: TraceFit
  ): Result<Settings, string>;
  /** The design after the control of one option writes the value, or why it does not take it. */
  option(
    params: Settings,
    id: string,
    field: PocketOption,
    value: unknown
  ): Result<Settings, string>;
  newId(): string;
}

function withOptions(
  params: Settings,
  id: string,
  pocket: NewPocket | NewPathPocket,
  rules: NewPocketRules
): Result<Settings, string> {
  let next = params;
  for (const field of POCKET_OPTIONS) {
    const value = pocket[field];
    if (value === undefined) continue;
    const set = rules.option(next, id, field, value);
    if (!isOk(set)) return set;
    next = set.value;
  }
  return ok(next);
}

export const parseReason = (
  issue: { path: PropertyKey[]; message: string } | undefined,
  subject: string,
  fallback: string
): string => `${issue?.path.join('.') || subject}: ${issue?.message ?? fallback}`;

const NO_TRACES = 'This tool keeps no photo traces. Give the outline as points or as d.';
const NO_TRACE =
  'The app holds no outline with that trace id now. After a reload, ask the reader to send the photo again, then call read_photo_outlines again. An outline that was too rough to keep has no id that works: cut a plain shape from its sizes.';
const NO_SCAN_TRACE = `No open photo scan holds an outline with that trace. A scan lasts ${PHOTO_SCAN_LIMITS.MINUTES} minutes: read_photo_scan gives the traces of a scan, and start_photo_scan opens a new one.`;
const NO_SCALE =
  'The photo of that trace shows no scale, so its outline has no size. Give lengthMm, the real length of the long side of the tool in mm.';
const hundredth = (value: number): number => Math.round(value * 100) / 100;

interface Outlined {
  readonly pocket: NewPathPocket;
  readonly traced?: TraceFit;
}

function withTracedOutline(pocket: NewPathPocket, rules: NewPocketRules): Result<Outlined, string> {
  const { trace, lengthMm, ...rest } = pocket;
  if (trace === undefined) return ok({ pocket });
  if (rules.tracedOutline === undefined) return err(NO_TRACES);
  const outline = rules.tracedOutline(trace);
  if (outline === null) return err(SCAN_TRACE_REF.test(trace) ? NO_SCAN_TRACE : NO_TRACE);
  if (lengthMm === undefined && outline.units === 'px') return err(NO_SCALE);
  const factor = lengthMm === undefined ? 1 : lengthMm / outline.long;
  const sized = newPathPocket.safeParse({
    ...rest,
    points: outline.points.map(([x, y]) => [hundredth(x * factor), hundredth(y * factor)]),
  });
  return sized.success
    ? ok({ pocket: sized.data, traced: { slackMm: outline.slack * factor } })
    : err(parseReason(sized.error.issues.at(0), 'the traced outline', 'not an outline'));
}

const PRESET_FIELDS = ['width', 'depth', 'cutDepth'] as const;

function addKnifeSlot(
  params: Settings,
  head: string,
  value: unknown,
  rules: NewPocketRules,
  added: Map<string, string>
): Result<Settings, NewPocketRefusal> {
  const given = PRESET_FIELDS.filter((field) => Object.hasOwn(value as object, field));
  if (given.length > 0)
    return err(
      `A knife slot takes width, depth and cutDepth from its preset. Leave out ${given.join(' and ')}, or choose another preset.`
    );
  const slot = newKnifeSlot.safeParse(value);
  if (!slot.success)
    return err(parseReason(slot.error.issues.at(0), 'the knife slot', 'not a knife slot'));
  const id = rules.newId();
  const next = rules.add(params, slot.data, id);
  const cutouts = Array.isArray(next.cutouts) ? (next.cutouts as Cutout[]) : [];
  const cutMm = cutouts.find((c) => c.id === id)?.cutDepth ?? 0;
  const { fillMm } = rules.floor(params);
  if (cutMm > fillMm) {
    const grow = rules.heightFor(params, cutMm);
    return err(
      grow.height === null
        ? `The ${slot.data.preset} slot cuts ${cutMm} mm deep, and no bin height that the designer allows has a fill that deep. Choose a smaller knife.`
        : grow
    );
  }
  added.set(head, id);
  return ok(next);
}

/** The design with the pocket of `new.<n>` on it, or why the value is no pocket that the editor cuts. */
export function addNewPocket(
  params: Settings,
  head: string,
  value: unknown,
  rules: NewPocketRules,
  added: Map<string, string>
): Result<Settings, NewPocketRefusal> {
  if (added.has(head)) return err(`${head} already names a new pocket in these changes.`);
  if ((value as { shape?: unknown } | null)?.shape === 'knifeSlot')
    return addKnifeSlot(params, head, value, rules, added);
  if ((value as { shape?: unknown } | null)?.shape === 'path') {
    const drawn = newPathPocket.safeParse(value);
    if (!drawn.success)
      return err(parseReason(drawn.error.issues.at(0), 'the pocket', 'not a pocket'));
    const outlined = withTracedOutline(drawn.data, rules);
    if (!isOk(outlined)) return outlined;
    const { pocket: sized, traced } = outlined.value;
    const id = rules.newId();
    const placed = rules.addPath(params, sized, id, traced);
    if (!isOk(placed)) return placed;
    added.set(head, id);
    return withOptions(placed.value, id, sized, rules);
  }
  const pocket = newPocket.safeParse(value);
  if (!pocket.success)
    return err(parseReason(pocket.error.issues.at(0), 'the pocket', 'not a pocket'));
  if (pocket.data.taper !== undefined && pocket.data.shape !== 'trapezoid')
    return err('Only a trapezoid takes a taper.');
  const id = rules.newId();
  added.set(head, id);
  return withOptions(rules.add(params, pocket.data, id), id, pocket.data, rules);
}
