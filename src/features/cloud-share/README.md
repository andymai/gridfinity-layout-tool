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

- `components/ShareButton/` — icon-only header button + `SharePopover` controls
- `components/ShareModal.tsx` — link/file/JSON share dialog for any stored layout
- `components/SharedLayoutImporter.tsx` — import from `/l/shareId` URL
- `components/SharedLayoutBanner.tsx` — banner (`SharedLayoutBannerFallback`: Reload strip if its file fails)
- `hooks/useCloudShare.ts` — share CRUD operations
- `hooks/useOwnedShareSync.ts` — auto-sync owned shares (5s debounce)
- `hooks/useCloudShareAutoSync.ts` — auto-sync in collab mode (1s debounce)
- `utils/cloudShare.ts` — share fingerprints and dates
- `utils/shareRequests.ts` — one share request per layout at a time

## Permission Model

| Permission | Access                      |
| ---------- | --------------------------- |
| `view`     | Read-only, anyone with link |
| `edit`     | Collaborative editing       |

Delete token: random secret, hashed server-side, required for mutations.

## Gotchas

1. **Share ID starts as the layout's ID** - a create that 409s re-shares under a fresh ID, kept in `entry.cloudShare.id`
2. **Shares are permanent** - no expiration, only explicit delete
3. **Staging bins never sync** - filtered from fingerprint
4. **Owner can't see own share in "Shared with me"**
5. **Bin designs travel with the layout** - `bin.linkedDesignId` names a design in the
   _sharer's_ IndexedDB, so the payload carries a sibling `linkedDesigns` array and the
   recipient materializes local copies (`restoreSharedDesigns`). Any new `Bin` field must be
   added to the server sanitizer (`api/_lib/validation.ts`) AND both client import
   paths (`validationImport.ts`, `validationSalvage.ts`) — all three rebuild bins
   field-by-field and silently drop anything unlisted.
   A signed-in sharer's designs name their meshes by file, and `meshFiles` gives each file's
   CDN URL; otherwise the meshes travel inline, inside the 512KB.
6. **Restored design ids are derived, not generated** - hashed from (share id, source design
   id) so re-opening a link updates them. A design changed since
   (`src/core/storage/restoredDesigns.ts` keeps the `updatedAt` of each restore) stays. If its
   content differs or it has an export name, the link's gets the id plus `_sent` (then `_sent2`).
   Sign-in replaces an unchanged one with the account's.
7. **A failed auto-sync upload retries** - `utils/shareUploads.ts` sends it again after
   `UPLOAD_RETRY_DELAYS_MS` when `isRetryable` allows the error. A newer upload or
   `keepShareLayout` cancels the retry, and it sends only while the upload's `current()`
   holds, so a layout that a local or remote change replaced never goes out late.
   A permanent error shows one toast (`hooks/shareRefusal.ts`) until a save or a change to
   `content()`: the delete token and the link's fields. Unlike `key`, it counts the stash, which
   the server checks. No toast comes when the layout already differs; if it is closed,
   `replacement()` sends the stored one.
8. **Every link saves the open layout first** - the importer, a link's decoder and a
   share's fetch load on demand, and the person can edit meanwhile. `leaveAfterCatchUp`
   stores the autosave's last second. When a save fails, the layout stays open, and a link
   that is still in the address opens after a reload. A save or delete in another tab does not stop the link
   of another person.
9. **Save and discard replace the share link in the address** - otherwise a reload opens it again.
   A return to the planner reads the address again (`returnToLink`), but not for a link that
   this tab closed (`closePreviewLink`, in sessionStorage). Both act on the layout
   the person saw: another link opened before their queue turn stays open. When an own layout
   opened first, a save stores nothing and says so. `SharedLayoutBannerFallback` replaces
   the link only as the page reloads.
10. **A pasted link that changes only the hash does not load the page again** - so the importer
    also opens `#share=`, `#plan=` and `#layout=` links on `hashchange`, but not on one
    that comes from another page, which `returnToLink` handles. The latest link wins,
    also over a late cloud share. An edited preview asks first, and Back drops a loading link
    and its answer.
    A paste opens a closed link again, but Back does not: `isEntryRead` tells them apart by a
    mark in `history.state`.
11. **The library entry decides which link the share window shows** - another tab can change it,
    so `useCloudShare` drops a `success` whose link is not the entry's, and `copyUrl` copies only
    the entry's link. On success, `sharing` and `updating` last until the entry has the change.
12. **`closeOwnLinkAtStart` runs before another tab can delete the layout** - and
    `closeOpenLayoutLink` runs when the person leaves the planner, so that Back does not open
    the address of a deleted own layout as a share.

## Limits

- Size: 500KB max (layout), 512KB max (linked designs, budgeted separately)
- Bins: 2500 max
- Linked designs: 250 max
- Rate: 100/min (create, update, view, delete)
