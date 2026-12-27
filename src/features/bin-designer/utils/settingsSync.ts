import { isErr } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import type { BinParams } from '@/features/bin-designer/types';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import type { DesignerPanelGroup } from '@/shared/utils/designerPanelGroup';
import { SYNC_SETTING_LIST } from './settingsSyncList';
import type { SyncSettingId } from './settingsSyncList';
import type { SyncContext, SyncKey, SyncSettingDef } from './settingsSyncParts';
import { pocketReach, reachesFurther } from './settingsSyncPockets';
import type { PocketReach } from './settingsSyncPockets';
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
  /** Whether two bins agree on the setting. */
  readonly same: (a: BinParams, b: BinParams) => boolean;
  /** Whether the bin uses the feature. Absent for a setting that always holds a plain value. */
  readonly on?: (params: BinParams) => boolean;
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
  private pockets: PocketReach | undefined;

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

  reach(): PocketReach {
    this.pockets ??= pocketReach(this.params);
    return this.pockets;
  }
}

/** The settings that a bin asks for and cannot build. */
export function brokenSettings(params: BinParams, ctx: SyncContext): SyncSettingId[] {
  const facts = new BinFacts(params, ctx);
  return DEFS.filter((def) => facts.broken(def) !== undefined).map(({ id }) => id);
}

/** Each pass settles at least one more setting; this stops two that undo each other. */
const MAX_PASSES = 8;

interface Refusal {
  readonly reason: string;
  /** The setting that stands in the way. */
  readonly party?: Def;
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
  const holds = (def: Def, params: BinParams): boolean => (def.holds ?? def.same)(params, source);
  const write = (params: BinParams, defs: readonly Def[]): BinParams =>
    withStoreSyncs(
      DEFS.filter((def) => defs.includes(def)).reduce(
        (next, def) => def.write(next, source),
        params
      )
    );

  /**
   * Why `after` is not `before` plus the settings in `group`, or null. A
   * setting that is not ticked compares with `start`: two moves that are each
   * right can still add up to a change of it.
   */
  const refusal = (
    start: BinFacts,
    before: BinFacts,
    after: BinFacts,
    group: readonly Def[],
    chosen: readonly Def[]
  ): Refusal | null => {
    const others = DEFS.filter((def) => !group.includes(def));

    for (const def of [...group, ...others]) {
      const reason = after.broken(def);
      if (reason === undefined || before.broken(def) !== undefined) continue;
      if (chosen.includes(def) && from.broken(def) !== undefined) continue;
      return { reason, party: def };
    }
    for (const def of others) {
      const was = chosen.includes(def) ? before : start;
      const stops =
        (was.isOn(def) && !after.isOn(def)) ||
        def.lostWith?.(was.params, after.params) !== undefined;
      if (!stops && def.same(was.params, after.params)) continue;
      const blocked = group.find((one) => from.isOn(one) && before.lock(one));
      const reason =
        (blocked && before.lock(blocked)) ??
        after.lock(def) ??
        ctx.t('binDesigner.settingsSync.changesToo', { setting: ctx.t(def.labelKey) });
      return { reason, party: def };
    }
    for (const def of group) {
      const needed = def.lostWith?.(source, after.params);
      if (needed !== undefined) {
        return {
          reason: ctx.t('binDesigner.settingsSync.needsToo', {
            setting: ctx.t(labelKeyOf(needed)),
          }),
          party: DEFS.find((one) => one.id === needed),
        };
      }
      if (!holds(def, after.params) || (from.isOn(def) && !after.isOn(def))) {
        return { reason: after.lock(def) ?? ctx.t('binDesigner.settingsSync.outOfRange') };
      }
    }
    const drawnAs = group.some((def) => def.id === 'cutouts') ? from : before;
    if (reachesFurther(after.reach(), drawnAs.reach())) {
      return { reason: ctx.t('binDesigner.settingsSync.pocketsOutside') };
    }
    const fault = after.buildFault();
    return fault !== null && before.buildFault() === null ? { reason: fault } : null;
  };

  return {
    startsTicked: DEFS.filter(
      (def) => def.perBin !== true && !def.same(source, DEFAULT_BIN_PARAMS)
    ).map((def) => def.id),

    apply: (target, ticked) => {
      const chosen = DEFS.filter((def) => ticked.includes(def.id));
      const moving = chosen.filter((def) => !holds(def, target));
      const start = new BinFacts(target, ctx);
      let current = start;

      /** Moves the settings together, or says why this bin does not take them. */
      const take = (group: readonly Def[]): Refusal | null => {
        const next = new BinFacts(write(current.params, group), ctx);
        const refused = refusal(start, current, next, group, chosen);
        if (refused === null) current = next;
        return refused;
      };
      /** A ticked setting that stands in the way comes along, so a pair that only fits together moves. */
      const takeWithParties = (def: Def): string | null => {
        const group = [def];
        for (;;) {
          const refused = take(group);
          if (refused === null) return null;
          const { reason, party } = refused;
          if (party === undefined || group.includes(party) || !chosen.includes(party)) {
            return reason;
          }
          group.push(party);
        }
      };

      const reasons = new Map<SyncSettingId, string>();
      if (moving.length > 0) {
        take(moving);
        // One setting can wait for another, as a flat base waits for the
        // magnets to go, or stop matching when another moves, so each pass
        // tries again what is left.
        for (let pass = 0; pass < MAX_PASSES; pass++) {
          let moved = false;
          for (const def of chosen) {
            if (holds(def, current.params)) continue;
            const reason = takeWithParties(def);
            if (reason === null) moved = true;
            else reasons.set(def.id, reason);
          }
          if (!moved) break;
        }
      }

      const { params } = current;
      const held = chosen.filter((def) => holds(def, params));
      const ids = (defs: readonly Def[]): SyncSettingId[] => defs.map((def) => def.id);
      return {
        params,
        changed: ids(held.filter((def) => moving.includes(def))),
        unchanged: ids(held.filter((def) => !moving.includes(def))),
        skipped: chosen
          .filter((def) => !held.includes(def))
          .map((def) => ({
            setting: def.id,
            reason: reasons.get(def.id) ?? ctx.t('binDesigner.settingsSync.outOfRange'),
          })),
      };
    },
  };
}
