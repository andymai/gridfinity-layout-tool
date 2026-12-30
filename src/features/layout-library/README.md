# Layout Library

Multi-layout management with thumbnails, metadata, and URL routing.

```mermaid
graph TB
    LMM[LayoutManagerModal] -->|Tab| LL[LayoutList] & IV[ImportView]
    LL -->|ViewMode: grid| LGI[LayoutGridItem]
    LL -->|ViewMode: list| LLI[LayoutListItem]
    LL --> VMT[ViewModeToggle]
    LGI & LLI --> LA[LayoutActions]
    LA -->|CRUD| Storage[saveLayoutWithMetadata / deleteLayoutToRestore]
    Storage --> IDB[(IndexedDB)] & LS[(localStorage)]
    ULR[useLayoutRouting] -->|URL /l/id/slug| Switch[switchActiveLayout]
```

## Key Files

### Components

- `components/LayoutManagerModal/LayoutManagerModal.tsx` — main modal with tabs (layouts/import)
- `components/LayoutManagerModal/LayoutList.tsx` — layout grid/list view with search & sort
- `components/LayoutManagerModal/LayoutGridItem.tsx` — grid view card
- `components/LayoutManagerModal/LayoutListItem.tsx` — list view row
- `components/LayoutManagerModal/LayoutActions.tsx` — action menu (download/copy link/rename/duplicate/suggest name/delete)
- `components/LayoutManagerModal/ImportView.tsx` — JSON import UI
- `components/LayoutManagerModal/ViewModeToggle.tsx` — grid/list toggle
- `components/LayoutManagerModal/FolderTree.tsx` — folder rail beside the list: every layout, then nested folders, inline rename, two-click delete, a draft row for a new folder under the selection
- `components/LayoutManagerModal/FolderBreadcrumb.tsx`, `FolderPickList.tsx`, `MoveToFolderDialog.tsx` — the path above the list, the indented destination list, and the move dialog; the mobile Layouts panel reuses the first two
- `components/LayoutManagerModal/SharedWithMeList/` — shared layouts. No surface mounts it, so it is unreferenced outside its own test.
- `components/LayoutManagerModal/SharedWithMeItem.tsx` — shared layout item

Inline rename in the grid and list items uses `useInlineEdit` from `@/design-system`.
Rename is triggered from the row's action menu and the display carries an "Active"
badge, so these render both modes themselves rather than using `InlineEditText`.

### Hooks

- `hooks/useLayoutRouting.ts` — URL sync for bookmarkable layouts (`/l/{id}/{slug}`)
- `hooks/useDrawerLinkImport.ts` — opens a layout sized to a `?drawer=` link from the calculator and drawer pages; waits for translations because it stores a translated name

## Storage Keys

- **Library index**: `gridfinity-library-v1` (localStorage)
- **Individual layouts**: `gridfinity-layout-{uuid}` (IndexedDB)

## Core Operations

```
createNewLayout() → UUID + empty layout + entry
switchLayout(id) → save current, load target
duplicateLayout(id) → copy data, new UUID, "(copy)" suffix
deleteLayout(id) → remove from IndexedDB + library
```

## Folders

The tree lives in `LayoutLibrary.folders` with `LayoutEntry.folderId`; the rules
(name limits, no cycles, places only at the top, a deleted folder lifts its contents
to its parent) are pure functions in `@/core/storage` (`libraryFolders.ts`), and
`useLayoutFolders` (`@/shared/hooks`) applies one and saves. A `folderId` naming no
folder reads as the root and is kept: on a fresh device a layout can arrive before
its folder. Folders sync on their own; membership rides on each layout's
envelope as `folderId`, which the entry owns locally and exports never carry.

## Gotchas

1. **Can't delete last layout** - minimum 1 required
2. **Max 500 layouts** - warning at 450
3. **Switching saves current first**. Browser Back and Forward (`useLayoutRouting`)
   do too, and keep the layout open when that save fails. They also leave a
   preview, but ask first about edits
4. **useLayoutSwitcher** lives at `@/hooks/useLayoutSwitcher`
5. **Focus after a delete** goes to the next layout, or the last, through `useFocusAfterDelete`
