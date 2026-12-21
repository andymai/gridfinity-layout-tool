import { isErr } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { getRotatedBounds } from '@/features/bin-designer/components/panel/CutoutsSection/geometryCore';
import type { BinParams } from '@/features/bin-designer/types';
import type { DesignerPanelGroup } from '@/shared/utils/designerPanelGroup';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { sameJson } from '@/shared/utils/stableJson';
import { withStoreSyncs } from './paramWrite';
import { SYNC_SETTING_LIST } from './settingsSyncList';
import type { SyncSettingId } from './settingsSyncList';
import type { SyncContext, SyncKey, SyncSettingDef } from './settingsSyncParts';
import { placedBuildProblem, validateBinParams, validateParamsCompartments } from './validation';

export { LAYOUT_OWNED_KEYS } from './settingsSyncParts';
export type { SyncContext } from './settingsSyncParts';
export type { SyncSettingId } from './settingsSyncList';

export interface SyncSetting {
  readonly id: SyncSettingId;
  readonly group: DesignerPanelGroup;
  readonly labelKey: string;
  readonly keys: readonly SyncKey[];
  readonly read: (params: BinParams) => unknown;
}

type Def = SyncSettingDef & { readonly id: SyncSettingId };
const DEFS: readonly Def[] = SYNC_SETTING_LIST;

/** The settings that a sync can copy, in the order of the designer panel. */
export const SYNC_SETTINGS: readonly SyncSetting[] = DEFS;

const labelKeyOf = (id: string): string => DEFS.find((def) => def.id === id)?.labelKey ?? id;

export interface SkippedSetting {
  readonly setting: SyncSettingId;
  /** Why this bin does not take the setting, in the reader's language. */
  readonly reason: string;
}

export interface SyncResult {
  readonly params: BinParams;
  readonly changed: readonly SyncSettingId[];
  /** Ticked, and the same in both bins before the sync. */
  readonly unchanged: readonly SyncSettingId[];
  readonly skipped: readonly SkippedSetting[];
}

export interface SettingsSync {
  /** The settings where the source differs from a new bin, without those that fit one bin only. */
  readonly startsTicked: readonly SyncSettingId[];
  /**
   * `target` with the ticked settings of the source. A setting that this bin
   * cannot take is skipped with its reason, and a setting that is not ticked
   * never changes. The preview and the write both call this.
   */
  apply(target: BinParams, ticked: readonly SyncSettingId[]): SyncResult;
}

/** What the checks read from one version of a bin, each part worked out once. */
class BinFacts {
  private readonly locks = new Map<string, string | undefined>();
  private fault: string | null | undefined;
  private stray: number | undefined;

  readonly params: BinParams;
  private readonly ctx: SyncContext;

  constructor(params: BinParams, ctx: SyncContext) {
    this.params = params;
    this.ctx = ctx;
  }

  isOn(def: Def): boolean {
    return def.on?.(this.params) ?? true;
  }

  lock(def: Def): string | undefined {
    if (!this.locks.has(def.id)) this.locks.set(def.id, def.lock?.(this.params, this.ctx));
    return this.locks.get(def.id);
  }

  /** The reason that a part this bin asks for does not build. */
  broken(def: Def): string | undefined {
    return this.isOn(def) ? this.lock(def) : undefined;
  }

  buildFault(): string | null {
    this.fault ??= buildFault(this.params, this.ctx);
    return this.fault;
  }

  strayPockets(): number {
    this.stray ??= countStrayPockets(this.params);
    return this.stray;
  }
}

const EDGE_MM = 0.05;

function countStrayPockets(params: BinParams): number {
  if (params.style !== 'solid' || params.cutouts.length === 0) return 0;
  const { innerW, innerD } = cutoutInterior(params);
  return params.cutouts.filter((cutout) => {
    const { minX, minY, maxX, maxY } = getRotatedBounds(cutout);
    return minX < -EDGE_MM || minY < -EDGE_MM || maxX > innerW + EDGE_MM || maxY > innerD + EDGE_MM;
  }).length;
}

function buildFault(params: BinParams, { t }: SyncContext): string | null {
  const range = validateBinParams(params);
  if (isErr(range)) {
    const { code, field } = range.error;
    if (code === 'PATTERN_SIZE_LIMIT') {
      return t('binDesigner.size.patternNeedsSmallBin', {
        max: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION,
      });
    }
    if (field === 'height') return t('binDesigner.settingsSync.tooShort');
  }
  if (isErr(validateParamsCompartments(params))) {
    return t('binDesigner.settingsSync.compartmentsTooSmall');
  }
  switch (placedBuildProblem(params)) {
    case 'compartments':
      return t('binDesigner.settingsSync.compartmentsTooSmall');
    case 'height':
      return t('binDesigner.settingsSync.tooShort');
    case 'feet':
      return t('binDesigner.settingsSync.tooNarrow');
    case null:
      return isErr(range) ? t('binDesigner.settingsSync.outOfRange') : null;
  }
}

/**
 * Prepares a sync of the settings of one bin onto others.
 *
 * The designer's own switches turn off whatever stands in their way. That is
 * right for one bin on the screen and wrong for ten that are not, so a sync
 * writes each setting plainly and refuses the ones that would break or change
 * something else.
 */
export function settingsSync(source: BinParams, ctx: SyncContext): SettingsSync {
  const from = new BinFacts(source, ctx);
  const matches = (def: Def, a: BinParams, b: BinParams): boolean =>
    sameJson(def.read(a), def.read(b));

  const write = (params: BinParams, defs: readonly Def[]): BinParams =>
    withStoreSyncs(defs.reduce((next, def) => def.write(next, source), params));

  /** Why `after` is not `before` plus the settings in `taken`, or null. */
  const conflict = (
    before: BinFacts,
    after: BinFacts,
    taken: ReadonlySet<SyncSettingId>,
    subjects: readonly Def[]
  ): string | null => {
    const others = DEFS.filter((def) => !subjects.includes(def));

    for (const def of [...subjects, ...others]) {
      const reason = after.broken(def);
      if (reason === undefined || before.broken(def) !== undefined) continue;
      if (taken.has(def.id) && from.broken(def) !== undefined) continue;
      return reason;
    }
    for (const def of DEFS) {
      if (taken.has(def.id) || matches(def, before.params, after.params)) continue;
      const blocked = subjects.find((subject) => from.isOn(subject) && before.lock(subject));
      return (
        (blocked && before.lock(blocked)) ??
        after.lock(def) ??
        ctx.t('binDesigner.settingsSync.changesToo', { setting: ctx.t(def.labelKey) })
      );
    }
    for (const def of subjects) {
      if (def.needs !== undefined && from.isOn(def) && !after.isOn(def)) {
        return ctx.t('binDesigner.settingsSync.needsToo', {
          setting: ctx.t(labelKeyOf(def.needs)),
        });
      }
      if (!matches(def, after.params, source)) {
        return after.lock(def) ?? ctx.t('binDesigner.settingsSync.outOfRange');
      }
    }
    if (after.strayPockets() > before.strayPockets()) {
      return ctx.t('binDesigner.settingsSync.pocketsOutside');
    }
    const fault = after.buildFault();
    return fault !== null && before.buildFault() === null ? fault : null;
  };

  return {
    startsTicked: DEFS.filter(
      (def) => def.perBin !== true && !matches(def, source, DEFAULT_BIN_PARAMS)
    ).map((def) => def.id),

    apply: (target, ticked) => {
      const chosen = DEFS.filter((def) => ticked.includes(def.id));
      const unchanged = chosen.filter((def) => matches(def, source, target));
      const moving = chosen.filter((def) => !unchanged.includes(def));
      const ids = (defs: readonly Def[]): SyncSettingId[] => defs.map((def) => def.id);
      const start = new BinFacts(target, ctx);
      if (moving.length === 0) {
        return { params: target, changed: [], unchanged: ids(unchanged), skipped: [] };
      }

      const whole = new BinFacts(write(target, moving), ctx);
      if (conflict(start, whole, new Set(ids(chosen)), moving) === null) {
        return {
          params: whole.params,
          changed: ids(moving),
          unchanged: ids(unchanged),
          skipped: [],
        };
      }

      // One setting can wait for another, as a flat base waits for the magnets
      // to go, so each pass tries again what the last one could not take.
      let current = start;
      let waiting: readonly Def[] = moving;
      const taken = new Set<SyncSettingId>();
      const reasons = new Map<SyncSettingId, string>();
      for (let moved = true; moved && waiting.length > 0;) {
        moved = false;
        const still: Def[] = [];
        for (const def of waiting) {
          const next = new BinFacts(write(current.params, [def]), ctx);
          const reason = conflict(current, next, new Set([...taken, def.id]), [def]);
          if (reason === null) {
            current = next;
            taken.add(def.id);
            moved = true;
          } else {
            reasons.set(def.id, reason);
            still.push(def);
          }
        }
        waiting = still;
      }
      return {
        params: current.params,
        changed: ids(moving.filter((def) => taken.has(def.id))),
        unchanged: ids(unchanged),
        skipped: waiting.map((def) => ({
          setting: def.id,
          reason: reasons.get(def.id) ?? '',
        })),
      };
    },
  };
}
