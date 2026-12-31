# Hooks

App-level hooks for keyboard shortcuts, layout switching, drawer settings, collaborative editing, and grid interactions.

```mermaid
graph TB
    subgraph "Interaction FSM"
        UI["useInteraction (public API)"]
        UI --> DRAW[useDrawInteraction]
        UI --> DRAG[useDragInteraction]
        UI --> RESIZE[useResizeInteraction]
        UI --> SDRAG[useStagingDragInteraction]
    end

    DS[useDrawerSettings] -->|dimensions, half-bin| LAY
    LS[useLayoutSwitcher] -->|CRUD, switch| LIB[(library store)] & LAY
    subgraph "Collaborative"
        CM[useCollabMode] --> CS[useCollabSync]
        CS -->|bidirectional| LB[Liveblocks]
        IP[useInterpolatedPresence] -->|cursor lerp| LB
    end
```

## Key Files

| File                        | Purpose                                                                  |
| --------------------------- | ------------------------------------------------------------------------ |
| `useDrawerSettings.ts`      | Drawer dimensions, half-bin toggle/remediation, physical units, defaults |
| `useLayoutSwitcher.ts`      | Atomic layout CRUD: switch, create, delete, duplicate, import            |
| `useBinGeometry.ts`         | Three.js geometry generation for 3D bin preview                          |
| `useContextMenu.ts`         | Right-click menu lifecycle (position, outside-click, escape)             |
| `useClampedMenuPosition.ts` | Keeps a menu that opens at the pointer inside the window                 |
| `useCardEscape.ts`          | Escape for a floating card: what is open over it takes the key first     |
| `useMenuKeyboardNav.ts`     | The keyboard contract `role="menu"` promises: focus-in, arrows, Home/End |
| `usePhotoDrop.ts`           | A photo dropped on an element; claims every drag of files over it        |
| `useDesignerRouting.ts`     | Bin Designer URL navigation with history integration                     |

## Collaborative Hooks

| Hook                         | Purpose                                                    |
| ---------------------------- | ---------------------------------------------------------- |
| `useCollabMode.ts`           | Detect if collab needed (feature flag + `edit` permission) |
| `useCollabSync.ts`           | Bidirectional sync FSM: pending → initializing → ready     |
| `useCollabPresence.ts`       | Cursor & interaction broadcasting (no-ops outside collab)  |
| `usePresence.ts`             | Aggregate participant list with join/leave toasts          |
| `useInterpolatedPresence.ts` | Smooth remote cursor animation (lerp 0.25, 300ms fade)     |

## Infrastructure Hooks

| Hook                      | Purpose                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| `useAnalytics.ts`         | Engaged-session tracking via visibilitychange                    |
| `useFeatureFlag.ts`       | Reactive flag check                                              |
| `useStorageMigration.ts`  | One-time localStorage → IndexedDB migration (idle, non-blocking) |
| `useTabletPanels.ts`      | Tablet overlay panel open/close with auto-collapse on mode entry |
| `use3DPreviewKeyboard.ts` | `V` toggle, Space expand, Escape close                           |

## Interaction Subsystem (`interactions/`)

See [`interactions/README.md`](./interactions/README.md) for the FSM architecture.

## Gotchas

1. **Interaction public API** — only `useInteraction` is the public entry point; mode hooks (`useDraw`, `useDrag`, etc.) are internal
2. **RAF throttling in parent** — the parent `useInteraction` throttles via RAF; mode hooks do NOT throttle (draw/paint need instant feedback)
3. **Stale closure prevention** — callbacks in `useLayoutSwitcher` use `getState()` for fresh state, not closure captures
4. **Collab sync loop prevention** — `lastEditSource === 'local'` skips re-sync of own edits
5. **View-only shares stay local** — `permission === 'view'` never connects to Liveblocks
   — but a `<canvas>` passes that check, so `App.tsx` gates the whole listener behind
   `isNonLayoutRoute`; without it a Bin Designer `Delete`/`r`/`w` also reaches the layout (#2896)
6. **Half-bin remediation** — `handleRemediate()` moves fractional bins to staging before disabling mode
7. **Layout switch side effects** — clears undo history, resets selection, updates URL slug, resets ML session
8. **`role="menu"` obliges keyboard nav** — any container with `role="menu"` MUST attach
   `useMenuKeyboardNav`, or use the `Menu` design-system primitive which has it built in.
   Declaring the role without arrow traversal is worse than declaring nothing: AT announces
   navigation that does not exist and the user follows it into a dead end (#3277). The hook
   matches `menuitem`, `menuitemcheckbox` and `menuitemradio` — a menu of toggles uses the
   latter two, and matching only `menuitem` leaves it with nothing to traverse.
