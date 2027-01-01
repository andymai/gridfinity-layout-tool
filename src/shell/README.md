# Components

App-level layout shells, modals, and responsive UI containers. Business logic lives in `src/features/`; these components orchestrate layout and navigation.

```mermaid
graph TB
    subgraph "Desktop ≥900px"
        DH[Header] --- DS[Sidebar<br/>left panel] --- DG[Grid Canvas] --- DR[RightPanel<br/>right panel]
    end

    subgraph "Tablet 768–900px"
        TH[Header] --- TPL[TabletPanelOverlay<br/>left] --- TG[Grid Canvas] --- TPR[TabletPanelOverlay<br/>right]
    end

    subgraph "Mobile <768px"
        MH[MobileHeader] --- MG[Grid Canvas] --- MBS[BottomSheet] --- MBN[BottomNavBar]
    end

    subgraph "Shared"
        COLLAB[Collab/] --- DP[DragPreview] --- DZ[DropZones]
        EB[ErrorBoundary] --- MOD[Modals/] --- LR[LiveRegion]
    end
```

## Subdirectories

| Directory        | Purpose                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `Collab/`        | Liveblocks integration: CollabProvider, cursors, ghosts, presence avatars, selection rings  |
| `Mobile/`        | Mobile-specific UI: MobileHeader, BottomNavBar, BottomSheet, MobileInspector, context menus |
| `Modals/`        | Full-screen overlays: SettingsModal (5 tabs), HelpModal                                     |
| `Tablet/`        | TabletPanelOverlay (slide-in 85vw panels), TabletPanelTriggers (FABs)                       |
| `Header/`        | App header with layout name, undo/redo, tool buttons, presence, sign-in / user menu         |
| `Sidebar/`       | Desktop left panel: layers, categories, drawer settings, inspiration gallery                |
| `RightPanel/`    | Desktop right panel: bin inspector, print list, split preview                               |
| `Print/`         | Print preview split view                                                                    |
| `DragPreview/`   | Floating ghost following cursor during drag/stagingDrag                                     |
| `DropZones/`     | Trash drop target (shows after first pointermove)                                           |
| `ErrorBoundary/` | Root error boundary with full-page recovery                                                 |
| `FirstFileStep/` | One-time card that opens the layout export                                                  |
| `LiveRegion/`    | ARIA live announcements for screen readers                                                  |
| `keyboard/`      | Global shortcut dispatch (`useKeyboard`); skips events while focus is in a text field       |
| `sync/`          | Sign-in session mount and the delete-account flow, wired to every feature's sync adapter    |
| `registrations/` | Mount-time registrations that hand feature stores to the storage layer                      |
| `hooks/`         | App-level hooks that span features: community like-return and digest checks                 |

## Responsive Strategy

| Breakpoint           | Layout                                    | Panels                      | Navigation            |
| -------------------- | ----------------------------------------- | --------------------------- | --------------------- |
| `< 768px` (mobile)   | MobileHeader + BottomSheet + BottomNavBar | Slide-up sheets             | 4 tabs + Export below |
| `768–900px` (tablet) | Header + TabletPanelOverlay × 2           | Slide-in overlays (85vw)    | Header toggle buttons |
| `≥ 900px` (desktop)  | Header + Sidebar + RightPanel             | Always visible, collapsible | Header toolbar        |

## Key Files

| File                         | Size | Purpose                                                 |
| ---------------------------- | ---- | ------------------------------------------------------- |
| `Sidebar.tsx`                | 25KB | Desktop left panel: layers, categories, drawer settings |
| `RightPanel.tsx`             | 8KB  | Desktop right panel: inspector, print list              |
| `Header.tsx`                 | 18KB | Full toolbar with modals, presence, layout manager      |
| `Mobile/BottomSheet.tsx`     | —    | Modal container with swipe-to-dismiss, ESC close        |
| `Mobile/BottomNavBar.tsx`    | —    | Fixed bar: layers, inspector, categories, list, Export  |
| `Collab/CollabProvider.tsx`  | —    | Liveblocks RoomProvider wrapper, user setup             |
| `Collab/PresenceAvatars.tsx` | —    | Smart wrapper: bar (desktop) or button (mobile)         |

## Gotchas

1. **PrintModal always mounted** — rendered even when closed because `@media print` CSS needs the portal in DOM
2. **No single mobile/tablet component** — responsive layout is composition of conditional renders, not a master component
3. **DropZones appear after pointermove** — prevents flicker on simple clicks; only shows trash zone during actual drag
4. **Two-tier error boundaries** — root `ErrorBoundary` for crashes; `PanelErrorBoundary` wraps each major panel for inline recovery
5. **Lazy loading with retry** — use `lazyWithRetry()` for PWA resilience; wrap a panel in `<Suspense fallback={<LoadingFallback />}>` inside a `PanelErrorBoundary`, a dialog in `DialogMountBoundary`, and any other part in `BackgroundMountBoundary`. Outside a boundary, one chunk that fails replaces the whole app with the error screen
6. **Feature content reused, not duplicated** — Mobile panels wrap the same feature components (ActiveLayerPanel, SingleBinInspector) in mobile-specific containers
7. **BottomSheet activeMobilePanel** — panels conditionally mount based on string ID; `toggleMobilePanel(id)` opens or closes
