import type { PreparedCall } from '@/agent/client/session';
import type { SettingDiff } from '@/agent/changes/baseplateChanges';
import type { ChangeChecks, GrownSize, PackedSize } from '@/agent/contract';

/** What a design change does to the placed bins that link to the design. */
export interface DesignPlan {
  readonly resize: number;
  readonly locked: number;
  readonly unlink: number;
  /** Bins linked to the design's variants, which follow when their designs save. */
  readonly variantBins: number;
  /** The open layout is shared live, so its bins update when the layout opens. */
  readonly collab: boolean;
}

/**
 * What a design change carries to the card and to Apply. Its findings are the
 * checks of the proposed design, each marked when the live design lacks it.
 */
export interface DesignCallData extends ChangeChecks {
  readonly tool: 'design';
  /** Pocket changes on the open design's floor, which the board shows as ghost pockets. */
  readonly pockets?: boolean;
  /** The model's own input, which Apply runs again on the design as it is then. */
  readonly input: unknown;
  readonly target: 'open' | 'new' | 'copy';
  /** The open design that the change is for; null for a new design. */
  readonly designId: string | null;
  /** The designer's session of that design, which tells two unsaved designs apart. */
  readonly session?: number | null;
  readonly name: string | null;
  readonly source?: string;
  readonly changes: readonly SettingDiff[];
  /** The compartment sizes that the bin has after the change, for a change that sets them. */
  readonly sizes?: { readonly columns: string; readonly rows: string } | null;
  /** The grid that a change with merges leaves. */
  readonly grid?: { readonly cols: number; readonly cells: readonly number[] };
  /** A design change's own pocket or raised shape changes, run on the design after its settings. */
  readonly pocketChanges?: readonly SettingDiff[];
  /** The bin before and after a change that packs its pockets. */
  readonly packed?: PackedSize;
  readonly grown?: GrownSize;
  readonly plan: DesignPlan | null;
  readonly more?: readonly { readonly name: string; readonly changes: readonly SettingDiff[] }[];
  /**
   * The open design, which "Change this design" gives a new design's settings
   * and pockets in place of its own. Only for one new design while a bin that
   * is no variant is open.
   */
  readonly into?: DesignInto;
  readonly prepareFailed?: true;
}

export interface DesignInto {
  readonly designId: string | null;
  readonly session: number;
  readonly name: string;
  readonly plan: DesignPlan;
}

export const isDesignCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'design';
