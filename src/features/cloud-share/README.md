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

- `components/ShareButton/` — icon-only header share button + `SharePopover` cloud sharing controls
- `components/ShareModal.tsx` — link/file/JSON share dialog (opened per-layout from the layout manager; loads non-active layouts from storage)
- `components/SharedLayoutImporter.tsx` — import from `/l/shareId` URL
- `components/SharedLayoutBanner.tsx` — banner for shared layouts
- `hooks/useCloudShare.ts` — share CRUD operations
- `hooks/useOwnedShareSync.ts` — auto-sync owned shares (5s debounce)
- `hooks/useCloudShareAutoSync.ts` — auto-sync in collab mode (1s debounce)
- `utils/cloudShare.ts` — fingerprinting and date formatting utilities
- `utils/shareRequests.ts` — runs the share, permission and delete requests of one layout in turn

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
   added explicitly to the server sanitizer (`api/_lib/validation.ts`) AND both client import
   paths (`validationImport.ts`, `validationSalvage.ts`) — all three rebuild bins
   field-by-field and silently drop anything unlisted.
   A signed-in sharer's designs name their meshes by file, and `meshFiles` gives each file's
   CDN URL; otherwise the meshes travel inline, inside the 512KB.
6. **Restored design ids are derived, not generated** - hashed from (share id, source design
   id) so re-opening a link updates the same records instead of duplicating them on
   every visit.
7. **A failed auto-sync upload retries** - `utils/shareUploads.ts` sends it again after
   `UPLOAD_RETRY_DELAYS_MS` when `isRetryable` allows the error. A newer upload or
   `keepShareLayout` cancels the retry, and it sends only while the upload's `current()`
   holds, so a layout that a local or remote change replaced never goes out late.

## Limits

- Size: 500KB max (layout), 512KB max (linked designs, budgeted separately)
- Bins: 2500 max
- Linked designs: 250 max
- Rate: 100/min (create, update, view, delete)
