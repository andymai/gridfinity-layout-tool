/**
 * Liveblocks configuration for real-time collaborative editing.
 *
 * This file sets up the Liveblocks client and creates typed React hooks
 * for accessing presence and storage data.
 *
 * @see https://liveblocks.io/docs/api-reference/liveblocks-react
 */

import { createClient } from '@liveblocks/client';
import { createRoomContext } from '@liveblocks/react';
import type { Layout, Coord, ResizeHandle } from './core/types';
import type { RoomLinkStamp } from '@/shared/utils/roomLinkStamp';
import { generateUUID } from '@/shared/utils/uuid';

/**
 * User presence data - ephemeral state visible to other users.
 * Presence is automatically cleared when a user disconnects.
 */
export interface UserPresence {
  /** Cursor position as normalized coords (0-1 range), null if outside grid */
  cursor: Coord | null;
  /** User's display name */
  name: string;
  /** User's assigned color (hex) */
  color: string;
  /** Current interaction hint for showing remote operation previews */
  interaction?: InteractionHint;
  /** Currently selected bin IDs (for Figma-style selection rings) */
  selectedBinIds?: string[];
}

export interface RoomUser {
  connectionId: number;
  /** The userId /api/liveblocks-auth signed into the room token; what metadata.ownerId holds. */
  id?: string;
  presence: UserPresence;
}

/**
 * Hints about what interaction a remote user is performing.
 * Used to show visual previews of other users' in-progress operations.
 */
export type InteractionHint =
  | { type: 'idle' }
  | { type: 'selecting'; start: Coord; current: Coord }
  | { type: 'dragging'; binIds: string[]; delta: Coord }
  | { type: 'resizing'; binIds: string[]; handle: ResizeHandle }
  | { type: 'drawing'; start: Coord; current: Coord };

/**
 * Liveblocks storage structure - persistent shared state.
 * This data is synchronized in real-time between all connected users.
 */
export interface LiveblocksStorage {
  /** The shared layout data */
  layout: Layout;
  /** Metadata about the collaborative session. Rooms seeded before version 2 carry no stamp. */
  metadata: RoomLinkStamp & {
    /** Owner's browser fingerprint ID */
    ownerId: string;
    /** Current permission level for non-owner users */
    permission: 'view' | 'edit';
    /** Schema version for migrations */
    version: number;
  };
}

// Liveblocks only fills a missing top-level key from initialStorage when the
// joining client can write, so a read-only client in a never-populated room
// sees neither key.
export type LiveblocksStorageRoot = Partial<LiveblocksStorage>;

/**
 * Check if Liveblocks is configured.
 * Collaborative features are disabled when the public key is not set.
 * Requires VITE_LIVEBLOCKS_PUBLIC_KEY (client) and LIVEBLOCKS_SECRET_KEY (server).
 */
const LIVEBLOCKS_PUBLIC_KEY = import.meta.env.VITE_LIVEBLOCKS_PUBLIC_KEY as string | undefined;
export const isLiveblocksConfigured = Boolean(LIVEBLOCKS_PUBLIC_KEY);

/**
 * Liveblocks client configuration.
 *
 * Uses server-side auth endpoint for permission enforcement:
 * - 'edit' shares grant write access to all collaborators
 * - 'view' shares grant read-only access to non-owners
 *
 * Requires LIVEBLOCKS_SECRET_KEY on the server side.
 * Client is only created when the public key is available.
 */
const LIVEBLOCKS_USER_ID_KEY = 'gridfinity-user-id';

/**
 * Get or create a stable anonymous user ID for this browser session.
 * Mirrors the getUserId() logic in CollabProvider.tsx — must stay in sync.
 */
function getLiveblocksUserId(): string {
  try {
    const stored = localStorage.getItem(LIVEBLOCKS_USER_ID_KEY);
    if (stored) return stored;
    const id = generateUUID();
    localStorage.setItem(LIVEBLOCKS_USER_ID_KEY, id);
    return id;
  } catch {
    return generateUUID();
  }
}

const client = isLiveblocksConfigured
  ? createClient({
      // authEndpoint must be a function (not a string) so we can send userId.
      // When given a string, the SDK only POSTs { room }, which causes a 400
      // from liveblocks-auth.ts ("Missing user ID").
      authEndpoint: async (room) => {
        const userId = getLiveblocksUserId();
        const response = await fetch('/api/liveblocks-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room, userId }),
        });
        if (!response.ok) throw new Error('Liveblocks authentication failed');
        return response.json() as Promise<{ token: string }>;
      },
      // Throttle presence updates to 20fps (50ms) to balance smoothness and bandwidth
      throttle: 50,
    })
  : null;

/**
 * Create typed room context with our presence and storage types.
 * This provides React hooks that are automatically typed to our schema.
 *
 * Note: Type assertion to `any` is used because Liveblocks requires types to
 * extend JsonObject (with index signatures), but our interfaces define specific
 * properties without index signatures for type safety. The hooks below are
 * re-exported with proper typing via type assertions.
 *
 * This is a common pattern with Liveblocks - see their examples:
 * @see https://liveblocks.io/docs/guides/how-to-create-a-collaborative-to-do-list-with-react-and-liveblocks
 *
 * TODO: When Liveblocks adds better TypeScript support for strict types,
 * update this to use UserPresence and LiveblocksStorage directly.
 *
 * Context is only created when the client is available.
 */
// oxlint-disable-next-line @typescript-eslint/no-explicit-any -- Liveblocks requires JsonObject types, our strict interfaces are cast via hook re-exports
const context = client ? createRoomContext<any, any>(client) : null;

/**
 * Stub RoomProvider for when Liveblocks is not configured.
 * Just renders children without any collaborative features.
 */
const StubRoomProvider: React.ComponentType<{
  id: string;
  initialPresence: UserPresence;
  initialStorage?: LiveblocksStorage;
  children: React.ReactNode;
}> = ({ children }) => children as React.ReactElement;

/**
 * Helper to create a stub hook that throws when called without Liveblocks configured.
 * This helps catch programming errors where hooks are used without checking isLiveblocksConfigured.
 */
const createUnconfiguredHook = (hookName: string) => () => {
  throw new Error(
    `${hookName} called but Liveblocks is not configured. ` +
      `Check isLiveblocksConfigured before using collaborative features.`
  );
};

/**
 * Safe stub hooks that return empty/default values.
 * These can be called unconditionally without throwing.
 */
const safeStubHooks = {
  useOthers: () => [] as readonly RoomUser[],
  useSelf: () => null as RoomUser | null,
  useStatus: () => 'initial' as string,
  useStorage: <T>(_selector: (root: LiveblocksStorageRoot) => T) => null as T | null,
};

/**
 * Create a safe wrapper around a Liveblocks hook that catches
 * "RoomProvider missing" errors and returns a fallback value.
 *
 * This allows hooks to be called outside of RoomProvider without crashing,
 * which is important during the loading phase when SharedLayoutImporter
 * hasn't yet determined if we're in collaborative mode.
 */
function createSafeHook<TArgs extends unknown[], TReturn>(
  realHook: ((...args: TArgs) => TReturn) | null | undefined,
  stubHook: (...args: TArgs) => TReturn
): (...args: TArgs) => TReturn {
  if (!realHook) return stubHook;

  return (...args: TArgs): TReturn => {
    try {
      return realHook(...args);
    } catch (error) {
      // Check if this is the "RoomProvider missing" error
      if (error instanceof Error && error.message.includes('RoomProvider')) {
        // Return safe default instead of crashing
        return stubHook(...args);
      }
      // Re-throw other errors
      throw error;
    }
  };
}

// Re-export hooks with proper typing via type assertions
// When Liveblocks is not configured, provide stubs that throw helpful errors
export const RoomProvider = (context?.RoomProvider ?? StubRoomProvider) as React.ComponentType<{
  id: string;
  initialPresence: UserPresence;
  initialStorage?: LiveblocksStorage;
  children: React.ReactNode;
}>;
export const useMyPresence = (context?.useMyPresence ??
  createUnconfiguredHook('useMyPresence')) as () => [
  UserPresence,
  (patch: Partial<UserPresence>) => void,
];
// context.useUpdateMyPresence is `any` (createRoomContext<any, any>), so the
// cast pins the public signature for callers like CollabProvider.
export const useUpdateMyPresence = (context?.useUpdateMyPresence ??
  createUnconfiguredHook('useUpdateMyPresence')) as () => (patch: Partial<UserPresence>) => void;
// Safe hooks that return defaults when not configured OR when called outside RoomProvider
// These can be called unconditionally - they catch RoomProvider errors and return safe defaults
export const useOthers = createSafeHook(
  context?.useOthers as (() => readonly RoomUser[]) | undefined,
  safeStubHooks.useOthers
);

export const useOthersMapped =
  context?.useOthersMapped ?? createUnconfiguredHook('useOthersMapped');
export const useOthersConnectionIds =
  context?.useOthersConnectionIds ?? createUnconfiguredHook('useOthersConnectionIds');
export const useOther = context?.useOther ?? createUnconfiguredHook('useOther');

export const useSelf = createSafeHook(
  context?.useSelf as (() => RoomUser | null) | undefined,
  safeStubHooks.useSelf
);

export const useStorage = createSafeHook(
  context?.useStorage as
    | (<T>(selector: (root: LiveblocksStorageRoot) => T) => T | null)
    | undefined,
  safeStubHooks.useStorage
) as <T>(selector: (root: LiveblocksStorageRoot) => T) => T | null;
export const useMutation = context?.useMutation ?? createUnconfiguredHook('useMutation');
export const useRoom = (context?.useRoom ?? createUnconfiguredHook('useRoom')) as () => {
  readonly id: string;
};
export const useBroadcastEvent =
  context?.useBroadcastEvent ?? createUnconfiguredHook('useBroadcastEvent');
// Explicit type annotation prevents TS2883 ("Property has or is using private name X")
// when emitting declarations for composite projects: the inferred type would reference
// private Liveblocks internals (RoomEventMessage<P, U, E>) that the public d.ts cannot
// resolve.
export const useEventListener: (
  callback: (data: { event: unknown; user: unknown; connectionId: number }) => void
) => void = context?.useEventListener ?? createUnconfiguredHook('useEventListener');

export const useStatus = createSafeHook(
  context?.useStatus as (() => string) | undefined,
  safeStubHooks.useStatus
);
export const useHistory = context?.useHistory ?? createUnconfiguredHook('useHistory');
export const useUndo = context?.useUndo ?? createUnconfiguredHook('useUndo');
export const useRedo = context?.useRedo ?? createUnconfiguredHook('useRedo');
export const useCanUndo = context?.useCanUndo ?? createUnconfiguredHook('useCanUndo');
export const useCanRedo = context?.useCanRedo ?? createUnconfiguredHook('useCanRedo');
