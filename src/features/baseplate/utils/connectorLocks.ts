import type { StoredBaseplateParams } from '@/core/types';
import { BASEPLATE_CONNECTOR_STYLES } from '@/shared/types/bin';
import type { BaseplateConnectorStyle } from '@/shared/types/bin';
import type { BaseplateTiling } from '../types/tiling';
import { marginSeamsHaveKeyRoom, splitSeamsHaveNoRoom } from './connectorKeys';

export type ConnectorLock =
  | 'onePiece'
  | 'onlyMargins'
  | 'snapClipNoStack'
  | 'snapClipTooThin'
  | 'noRoom';

export type ConnectorLocks = Readonly<Partial<Record<BaseplateConnectorStyle, ConnectorLock>>>;

export interface ConnectorLockInput {
  readonly stored: StoredBaseplateParams;
  readonly tiling: BaseplateTiling;
  readonly stackActive: boolean;
  readonly snapClipFits: boolean;
}

const everyStyle = (lock: ConnectorLock): ConnectorLocks => ({
  dovetail: lock,
  puzzle: lock,
  dovetailKey: lock,
  snapClip: lock,
});

/** Why each connector style that this plate can't use is off. */
export function connectorLocks(input: ConnectorLockInput): ConnectorLocks {
  const { stored, tiling, stackActive, snapClipFits } = input;
  if (!tiling.isSplit) return everyStyle(tiling.margins.length > 0 ? 'onlyMargins' : 'onePiece');

  // No split seam has a cell boundary, so a seated key or clip has nowhere to
  // sit there. Dovetail and Puzzle still put one connector at each seam's
  // middle, and a keyed detached rail can still seat its key on its own seam.
  const seamsTooShort = splitSeamsHaveNoRoom(tiling);
  const railsTakeKeys =
    stored.detachMargins === true &&
    stored.detachMarginConnector === true &&
    marginSeamsHaveKeyRoom(tiling);
  const snapClip = stackActive
    ? 'snapClipNoStack'
    : !snapClipFits
      ? 'snapClipTooThin'
      : seamsTooShort
        ? 'noRoom'
        : undefined;
  return {
    ...(seamsTooShort && !railsTakeKeys ? { dovetailKey: 'noRoom' } : {}),
    ...(snapClip !== undefined ? { snapClip } : {}),
  };
}

/** The one reason that every style is off for, or undefined while a style can be picked. */
export function everyConnectorLock(locks: ConnectorLocks): ConnectorLock | undefined {
  const [first, ...rest] = BASEPLATE_CONNECTOR_STYLES.map((style) => locks[style]);
  return rest.every((lock) => lock === first) ? first : undefined;
}
