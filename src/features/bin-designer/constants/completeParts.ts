import { isRecord } from '@/shared/utils/isRecord';
import type { BinParams, TrayBottomConfig } from '../types';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import { LID_ATTACHMENTS, trayAttachmentOf } from '../types/lid';

type Part = Readonly<Record<string, unknown>>;

const TAPER = { profile: 'chamfer', bandHeight: 0, left: 0, right: 0, front: 0, back: 0 };
/** The slots of a custom grid follow its cells, so one cell has no slots. */
const ONE_CELL = { cols: 1, rows: 1, cells: [0] };

function filled<T>(part: T, defaults: Part): T {
  if (!isRecord(part)) return part;
  const absent = Object.entries(defaults).filter(([key]) => part[key] === undefined);
  return { ...part, ...Object.fromEntries(absent) };
}

const kindOf = (value: unknown): string =>
  `${typeof value} ${Array.isArray(value)} ${Number.isFinite(value)}`;

/** Whether a setting is absent and each other one has the right type. */
function isIncomplete(part: unknown, sample: Part): boolean {
  if (!isRecord(part)) return false;
  const complete = filled(part, sample);
  const keys = Object.keys(sample);
  const isRight = keys.every((key) => kindOf(complete[key]) === kindOf(sample[key]));
  return isRight && keys.some((key) => part[key] === undefined);
}

function withOffset<T extends { readonly textStyle?: unknown }>(part: T): T {
  const style = part.textStyle;
  if (!isRecord(style) || !style.offset) return part;
  return { ...part, textStyle: { ...style, offset: filled(style.offset, { x: 0, y: 0 }) } };
}

/** Adds only what a tray must have. A later lid base adds the rest, and makes an old magnet hole wider. */
function completeTray(tray: Partial<TrayBottomConfig>): TrayBottomConfig {
  const { attachment, clickRails, retentionMagnet } = tray;
  const { diameter, clearance, depth } = DEFAULT_TRAY_BOTTOM.retentionMagnet;
  const hole = retentionMagnet?.diameter === undefined ? { diameter, clearance } : {};
  const known = LID_ATTACHMENTS.find((one) => one === attachment);
  const parts = {
    ...tray,
    attachment: known ? trayAttachmentOf(known) : attachment,
    clickRails: filled(clickRails, { ...DEFAULT_TRAY_BOTTOM.clickRails }),
    retentionMagnet: filled(retentionMagnet, { ...hole, depth }),
  };
  return filled(parts as TrayBottomConfig, { attachment: 'clickRails', extraHeightMm: 0 });
}

/** Completes each part of a design that has a setting missing. A wrong value stays, for the check. */
export function withCompleteParts(params: BinParams): BinParams {
  const { base, overhang, slotConfig } = params;
  const { taper: stored, ...sides } = overhang ?? {};
  // The angles of a draft give its sides, and it is as tall as its wall.
  const taper = stored?.profile === 'draft' ? filled(stored, TAPER) : stored;
  return {
    ...params,
    label: withOffset(params.label),
    cutouts: params.cutouts.map(withOffset),
    ...(isRecord(base.trayBottom) &&
      base.style !== 'lid' && { base: { ...base, trayBottom: completeTray(base.trayBottom) } }),
    ...(isIncomplete(slotConfig.customGrid, ONE_CELL) && {
      slotConfig: { ...slotConfig, customGrid: ONE_CELL },
    }),
    // Without each setting of a taper, the wall is straight.
    ...(taper && { overhang: isIncomplete(taper, TAPER) ? sides : { ...overhang, taper } }),
  } as BinParams;
}
