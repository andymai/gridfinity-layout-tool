import { isRecord } from '@/shared/utils/isRecord';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import { LID_ATTACHMENTS, trayAttachmentOf } from '../types/lid';

type Part = Readonly<Record<string, unknown>>;

const TAPER = { profile: 'chamfer', bandHeight: 0, left: 0, right: 0, front: 0, back: 0 };
/** The slots of a custom grid follow its cells, so one cell has no slots. */
const ONE_CELL = { cols: 1, rows: 1, cells: [0] };

function filled(part: Part, defaults: Part): Part {
  const absent = Object.entries(defaults).filter(([key]) => part[key] === undefined);
  return { ...part, ...Object.fromEntries(absent) };
}

/** A part that is not an object stays as it is, for the check. */
function changed(holder: Part, key: string, to: (part: Part) => unknown): Part {
  const part = holder[key];
  return isRecord(part) ? { ...holder, [key]: to(part) } : holder;
}

const kindOf = (value: unknown): string =>
  `${typeof value} ${Array.isArray(value)} ${Number.isFinite(value)}`;

/** Whether a setting is absent and each other one has the right type. */
function isIncomplete(part: Part, sample: Part): boolean {
  const complete = filled(part, sample);
  const keys = Object.keys(sample);
  const isRight = keys.every((key) => kindOf(complete[key]) === kindOf(sample[key]));
  return isRight && keys.some((key) => part[key] === undefined);
}

const withOffset = (part: Part): Part =>
  changed(part, 'textStyle', (style) =>
    changed(style, 'offset', (offset) => filled(offset, { x: 0, y: 0 }))
  );

/**
 * The panel reads the tray of each base, and the migration completes only the tray of a
 * lid base. A magnet with a diameter and no clearance stays, for that migration.
 */
function withCompleteTray(tray: Part): Part {
  const { diameter, clearance, depth } = DEFAULT_TRAY_BOTTOM.retentionMagnet;
  const known = LID_ATTACHMENTS.find((one) => one === tray.attachment);
  const named = known ? { ...tray, attachment: trayAttachmentOf(known) } : tray;
  const railed = changed(named, 'clickRails', (rails) =>
    filled(rails, { ...DEFAULT_TRAY_BOTTOM.clickRails })
  );
  const whole = changed(railed, 'retentionMagnet', (magnet) =>
    filled(magnet, magnet.diameter === undefined ? { diameter, clearance, depth } : { depth })
  );
  return filled(whole, { ...DEFAULT_TRAY_BOTTOM });
}

function withCompleteTaper(overhang: Part): Part {
  const { taper, ...sides } = overhang;
  if (!isRecord(taper)) return overhang;
  // The angles of a draft give its sides, and it is as tall as its wall.
  const whole = taper.profile === 'draft' ? filled(taper, TAPER) : taper;
  // Without each setting of a taper, the wall is straight.
  return isIncomplete(whole, TAPER) ? sides : { ...sides, taper: whole };
}

/**
 * Completes each part of a raw design that has a setting missing, with the value that
 * builds the same bin. A wrong value stays, for the check. It runs before the migration,
 * which moves the overhang by the sides of a draft and has no number for an absent side.
 */
export function withCompleteParts(raw: Part): Part {
  let next = changed(raw, 'label', withOffset);
  next = changed(next, 'base', (base) =>
    base.style === 'lid' ? base : changed(base, 'trayBottom', withCompleteTray)
  );
  next = changed(next, 'slotConfig', (slots) =>
    changed(slots, 'customGrid', (grid) => (isIncomplete(grid, ONE_CELL) ? ONE_CELL : grid))
  );
  next = changed(next, 'overhang', withCompleteTaper);
  if (!Array.isArray(raw.cutouts)) return next;
  const cutouts = raw.cutouts.map((one: unknown) => (isRecord(one) ? withOffset(one) : one));
  return { ...next, cutouts };
}
