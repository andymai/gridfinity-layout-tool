# Cloud Share

Persistent cloud sharing via Vercel Blob with permission control.

```mermaid
graph TB
    subgraph Components
        SB[ShareButton] --> SP[SharePopover]
        SM[ShareModal]
        SLI[SharedLayoutImporter]
        SLB[SharedLayoutBanner]
    end
    subgraph API
        POST[POST /api/share] --> Blob[(Vercel Blob)]
        GET[GET /api/share/id]
        PUT[PUT /api/share/id]
    end
    subgraph AutoSync
        UOSS[useOwnedShareSync] -->|5s debounce| PUT
        UCAS[useCloudShareAutoSync] -->|1s debounce| PUT
    end
    SP --> POST & PUT
    SLI -->|/l/shareId| GET
```

## Key Files

- `components/SharedLayoutBanner.tsx` — `SharedLayoutBannerFallback` is a Reload strip if its file fails
- `hooks/useOwnedShareSync.ts` — auto-sync of owned shares; `hooks/useCloudShareAutoSync.ts` in a collab room
- `utils/shareRequests.ts` — one share request per layout at a time

## Permission Model

Anyone with the link can read a `view` share, and edit an `edit` share in the live room. `PUT`
and `DELETE` need the delete token, which the server stores only as a hash.

## Gotchas

1. **Share ID starts as the layout's ID** - a create that 409s retries under a fresh ID (`entry.cloudShare.id`)
2. **Shares do not expire** - only a delete ends one
3. **Staging bins never sync** - filtered from fingerprint
4. **Owner can't see own share in "Shared with me"**
5. **Bin designs travel with the layout** - `bin.linkedDesignId` names a design in the
   _sharer's_ IndexedDB, so the payload carries `linkedDesigns` and the
   recipient stores copies (`restoreSharedDesigns`). Add any new `Bin` field to
   `api/_lib/validation.ts`, `validationImport.ts` AND `validationSalvage.ts`: all three
   rebuild bins field by field and silently drop anything unlisted.
   A signed-in sharer's designs name their meshes by file, with CDN URLs in `meshFiles`;
   otherwise the meshes travel inline, inside `MAX_LINKED_DESIGNS_BYTES`.
6. **Restored design ids are derived, not generated** - hashed from (share id, source design
   id) so re-opening a link updates them. A design changed since the restore
   (`src/core/storage/restoredDesigns.ts`) stays. If its content differs or it has an export
   name, the link's gets the id plus `_sent` (then `_sent2`).
   Sign-in replaces an unchanged one with the account's.
7. **A failed auto-sync upload retries** (`utils/shareUploads.ts`) - a newer upload or
   `keepShareLayout` cancels the retry, and it sends only while the upload's `current()`
   holds, so a layout that a local or remote change replaced never goes out late.
   A permanent error shows one toast (`hooks/shareRefusal.ts`) until a save or a change to
   `content()`: the delete token and the link's fields, with the stash, which the server checks.
   If the layout already differs, no toast comes. The local uploader's `replacement()` then sends
   a closed one.
8. **Every link saves the open layout first** - link code loads on demand, and the person can
   edit meanwhile. `leaveAfterCatchUp` stores the autosave's last second. When a save fails, the
   layout stays open, and a link still in the address opens after a reload. A save or delete in
   another tab does not stop another person's link.
9. **Save and discard replace the share link in the address** - otherwise a reload opens it again.
   A return to the planner reads the address again (`returnToLink`), but not for a link that
   this tab closed (`closePreviewLink`). Both act on the layout the person saw: another link
   opened before their queue turn stays open. When an own layout opened first, a save stores
   nothing and says so. `SharedLayoutBannerFallback` replaces the link only as the page reloads.
10. **A pasted link that changes only the hash does not load the page again** - so the importer
    opens `#share=`, `#plan=` and `#layout=` links on `hashchange`, except from another page,
    which `returnToLink` handles.
    The latest link in the address wins, also over a late cloud share. An edited preview asks
    first, and Back drops a loading link and its answer. A paste opens a closed link again, but
    Back does not: `isEntryRead` finds a mark in `history.state`.
11. **The library entry decides which link the share window shows** - another tab can change it,
    so `useCloudShare` drops a `success` with another link, and `copyUrl` copies only
    the entry's. On success, `sharing` and `updating` last until the entry has the change.
12. **`closeOwnLinkAtStart` runs before another tab can delete the layout**, and
    `closeOpenLayoutLink` as the person leaves the planner - so Back does not open
    the address of a deleted own layout as a share.

## Limits

The layout (`SHARE_CONSTRAINTS`) and the linked designs (`api/_lib/sharedDesignsValidation.ts`)
have separate size budgets.
