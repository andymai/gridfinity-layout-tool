import { POCKET_OPTIONS, newPathPocket, newPocket } from '@/agent/contract';
import type { NewPathPocket, NewPocket, PocketOption } from '@/agent/contract';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';

type Settings = Record<string, unknown>;
type Ring = readonly (readonly [number, number])[];

/** The outline of a tool from a photo trace, as the app keeps it: its long side along x, and y up. */
export interface TracedOutline {
  /** px for a photo that shows no scale: the pocket then needs the real length of the tool. */
  readonly units: 'mm' | 'px';
  readonly long: number;
  /** How far the trace can lie outside the ring of the points, which hold fewer than the trace. */
  readonly slack: number;
  readonly points: Ring;
}

/** What the editor needs to make a pocket hold the tool of a trace. */
export interface TraceFit {
  readonly slackMm: number;
}

/** The editor's steps that place a new pocket. */
export interface NewPocketRules {
  /** Null when the app holds no outline with that id. A tool that keeps no traces leaves the rule out. */
  tracedOutline?(trace: string): TracedOutline | null;
  /** The design with a new pocket on top of the others, as the editor places one. */
  add(params: Settings, pocket: NewPocket, id: string): Settings;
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
  if (outline === null) return err(NO_TRACE);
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

/** The design with the pocket of `new.<n>` on it, or why the value is no pocket that the editor cuts. */
export function addNewPocket(
  params: Settings,
  head: string,
  value: unknown,
  rules: NewPocketRules,
  added: Map<string, string>
): Result<Settings, string> {
  if (added.has(head)) return err(`${head} already names a new pocket in these changes.`);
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
