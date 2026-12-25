import type { BinRoom, ProposeCutoutChangesData, RoomChange } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import type { SettingDiff } from '../changes/settingsPatch';

type Settings = Record<string, unknown>;

export interface PocketRow {
  readonly kind: 'add' | 'change' | 'remove';
  /** The stored id; for an added pocket, the id that Apply gives it. */
  readonly id: string;
  readonly before: Cutout | null;
  readonly after: Cutout | null;
}

export type PreparedCutouts =
  | {
      readonly kind: 'preview';
      readonly params: Settings;
      /** What Apply writes: each top-level setting that the change moves. */
      readonly patch: Settings;
      readonly rows: readonly PocketRow[];
      readonly changes: readonly SettingDiff[];
      /** The smaller bin that a fit leaves the pockets in, as propose_design_changes takes it. */
      readonly room?: BinRoom;
      /** A fit found the bin's own size, so no smaller bin holds the pockets. */
      readonly smallest?: true;
      /** The least plastic, in mm, that an arrange gap under the plastic that prints well leaves. */
      readonly thinMm?: number;
    }
  | { readonly kind: 'refused'; readonly data: ProposeCutoutChangesData };

export type RefusedCutouts = Extract<PreparedCutouts, { kind: 'refused' }>;

export const refused = (
  path: string | null,
  reason: string,
  room?: readonly RoomChange[]
): RefusedCutouts => ({
  kind: 'refused',
  // The server takes a reason of 400 characters at most, and a zod message can list each unknown key.
  data: {
    outcome: 'refused',
    path,
    reason: reason.slice(0, 400),
    ...(room ? { room: [...room] } : {}),
  },
});
