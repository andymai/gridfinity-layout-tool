# Sync (`api/sync/`)

Server endpoints for the multi-device sync feature. Stores per-user layouts and Bin Designer designs in Vercel Blob, with a per-user index in Redis. All endpoints require an authenticated session — see [`../auth/README.md`](../auth/README.md).

The client engine in `src/core/sync/` calls these for every signed-in user.

## Endpoints

| Endpoint                        | Method           | Rate Limit | Purpose                                                        |
| ------------------------------- | ---------------- | ---------- | -------------------------------------------------------------- |
| `/api/sync/layouts/[id]`        | GET              | 240/min    | Fetch envelope (200 / 404 / 410)                               |
| `/api/sync/layouts/[id]`        | PUT              | 60/min     | LWW write; 409 stale-write, 410 stale-resurrect                |
| `/api/sync/layouts/[id]`        | DELETE           | 60/min     | Tombstone, blob delete; 409 stale-delete                       |
| `/api/sync/designs/[id]`        | GET              | 240/min    | Fetch envelope (200 / 404 / 410)                               |
| `/api/sync/designs/[id]`        | PUT              | 60/min     | LWW write; reuses designer-payload validator                   |
| `/api/sync/designs/[id]`        | DELETE           | 60/min     | Tombstone, blob delete; 409 stale-delete                       |
| `/api/sync/designVersions/[id]` | GET              | 240/min    | Fetch envelope (200 / 404 / 410)                               |
| `/api/sync/designVersions/[id]` | PUT              | 60/min     | LWW write; reuses the designer-payload validator               |
| `/api/sync/designVersions/[id]` | DELETE           | 60/min     | Tombstone, blob delete; 409 stale-delete                       |
| `/api/sync/folders/[id]`        | GET              | 240/min    | Fetch envelope (200 / 404 / 410)                               |
| `/api/sync/folders/[id]`        | PUT              | 60/min     | LWW write; `{ name, parentId, color?, createdAt }`             |
| `/api/sync/folders/[id]`        | DELETE           | 60/min     | Tombstone, blob delete; 409 stale-delete                       |
| `/api/sync/cutoutItems/[id]`    | GET, PUT, DELETE | as above   | Cutout library items; off unless `CUTOUT_LIBRARY_SYNC_ENABLED` |
| `/api/sync/cutoutFolders/[id]`  | GET, PUT, DELETE | as above   | Cutout library folders; off with the items                     |
| `/api/sync/settings/print`      | GET, PUT, DELETE | as above   | Print settings; off unless `SETTINGS_SYNC_ENABLED`             |
| `/api/sync/manifest`            | GET              | 240/min    | Full per-user index + `If-Modified-Since` 304                  |
| `/api/sync/export`              | GET              | 240/min    | ZIP of all live items + manifest.json                          |
| `/api/sync/account`             | DELETE           | 60/min     | Cascade-delete sessions + KV + blobs                           |

Rate limits are keyed by `userId`, not IP — each authenticated user gets their own budget.

## Storage shape

### Cloud envelope (per item)

```ts
// users/{uid}/layouts/{id}.json (Vercel Blob)
{
  layout: Layout,           // sanitized via validateShareLayout
  modifiedAt: number,       // ms since epoch (LWW comparison value)
  schemaVersion: 4,         // as the client declared it; 1 when it declares none
}

// users/{uid}/designs/{id}.json
{
  design: BinParams,        // sanitized via validateDesignerShare, overhang up to SYNCED_OVERHANG_MM_MAX
  modifiedAt: number,
  schemaVersion: 2,
}

// users/{uid}/designVersions/{id}.json
{
  designVersion: {
    designId, name, createdAt, origin, pinned?,
    content,                // { name, params } or { name, kind, envelope, structure }
  },
  modifiedAt: number,
  schemaVersion: 1,
}
```

### Per-user index entry (Redis hash field value)

```ts
// HGETALL users:{uid}:index:layouts → { [id]: IndexEntry }
type IndexEntry = {
  modifiedAt: number;
  sizeBytes: number;
  deletedAt?: number; // tombstone marker, permanent
};

// Adjacent: SET users:{uid}:indexUpdatedAt {ms} on every mutation
//           bumps the cache key for /api/sync/manifest's 304 path.
```

`sizeBytes` is measured against the **sanitized** payload — the same bytes the
blob stores — so quota accounting matches reality. Each kind also has a
**pre-validation cap** that bounds CPU on huge inputs: layouts use
`SHARE_CONSTRAINTS.MAX_SIZE_BYTES` (500 KB, measured on `{ layout }`); designs
use `CONSTRAINTS.MAX_PAYLOAD_BYTES` (100 KB), or `MESH_MAX_PAYLOAD_BYTES` (2 MB)
when the design carries an inline mesh asset. The cap counts a subset of the request body, not
the full HTTP payload, since its only job is to gate the validator's workload.

### Folders

A layout-library folder is `{ name, parentId, color?, createdAt }`. Which layouts
sit in it travels on each layout's own envelope as `folderId`, so moving a layout
re-pushes the layout and two devices filing into one folder never conflict on
the folder. A `parentId` is not checked against the index: a parent missing on
the reading device reads as the root there.

### Design versions

`content` travels **uncompressed**, unlike the LZ string the client keeps in
IndexedDB: the server runs `validateDesignerShare` over it, which it cannot do
with an opaque blob. The adapter converts at that boundary.

No `thumbnail` field: a PNG data URL would consume most of `MAX_PAYLOAD_BYTES`,
and it regenerates locally from the params.

Quota counts differently here, since 100 items would be a few designs' history:
500 items / 25 MB, with the client capping each design at
`MAX_VERSIONS_PER_DESIGN`. A `413` surfaces as the usual quota toast; the
version is saved locally either way.

### Cutout library

`cutoutItems` and `cutoutFolders` (validated in `api/_lib/cutoutLibraryValidation.ts`)
answer `503`, and drop out of the manifest, unless `CUTOUT_LIBRARY_SYNC_ENABLED`
is `true`. The auth-and-sync skill covers how the client reads that.

### Settings

One item per group in `SETTINGS_IDS` (`api/_lib/settingsSyncValidation.ts`), gated like the cutout library. The client side is `src/core/store/syncedSettings.ts`.

## LWW + tombstone semantics (PUT)

Every write supplies a `modifiedAt` (ms epoch) representing the client's view of when the change happened. The server compares against the existing entry:

- **Existing live, server `modifiedAt` newer** — `409 Conflict` with the stored envelope. Client should replace local. On a tie, the higher payload hash wins; identical payloads get `200`.
- **CDN still serves the body from before an overwrite** — a GET or `409` sends that body with `X-Sync-Stale: 1`. After a GET the client asks again on its next poll.
- **Existing tombstone, `deletedAt` ≥ request `modifiedAt`** — `410 Gone`. The local edit predates the deletion; client must re-edit (bumping `modifiedAt`) to resurrect.
- **No existing OR tombstone with `deletedAt` < request `modifiedAt`** — write succeeds (resurrection clears the tombstone).
- **Mesh refs** — a design or version may name a mesh file by hash (see `/api/meshes/[hash]`) instead of carrying it inline. After the LWW gates, a ref the account does not hold, or any ref while `MESH_STORE_ENABLED` is off, gets `424` with code `MESH_MISSING` and the hashes in `missing`. The client uploads them and retries, so this is not a `409`.
- **Account** — a request for an item or the manifest whose `X-Sync-Account` is not the cookie's account gets `409` `ACCOUNT_MISMATCH`, no data, and changes nothing. `/api/meshes/[hash]` does the same for a PUT or HEAD.
- **Quota check** — happens after the LWW gate; PUT only consumes a slot when it's actually accepted.
- **Time of a DELETE** — `X-Sync-Deleted-At` (ms) names it, limited to `max(now, existing.modifiedAt + 1)`. A later edit stays and gets the `409` of a PUT that loses. On a tie, the delete wins. A tombstone moves only to a later time. A delete that wins also removes a blob that is not valid JSON or is `null`. One that loses to such a blob gets `stored: null`. `503` asks for a retry: the entry kept changing, the blob changed during the delete, or the CDN can hide a newer blob. Without the header, the arrival time counts, and the delete wins.

## Quotas

`api/_lib/quota.ts` enforces:

| Resource               | Cap                   |
| ---------------------- | --------------------- |
| Layouts count          | 100 per user          |
| Layouts bytes          | 10 MB per user        |
| Designs count          | 100 per user          |
| Designs bytes          | 10 MB per user        |
| Folders count          | 200 per user          |
| Cutout library items   | 1000 / 25 MB per user |
| Cutout library folders | 200 per user          |
| Settings               | 10 / 64 KB per user   |

Tombstones don't count. Quotas are independent per kind. Concurrent writes can briefly exceed by one item — caps are soft ceilings at this scale, not hard invariants.

## Why content filtering is skipped

The existing share endpoints (`/api/share`) run `filterLayoutContent` because shares are publicly accessible by their URL. Sync data is **user-private**: a user's own layouts / designs, never exposed to other users. Adding a content filter here would block users from saving their own work due to false positives in their own bin labels — a worse UX with no security benefit.

## Account deletion cascade

`DELETE /api/sync/account` answers `409` when its body names another session than the cookie. It runs in this order:

1. Mark the account (`users:{uid}:deleting`, 5 minutes), then end each session. A write under way finds both and takes itself back. Then end each assistant grant (`revokeAllGrants`), so a later error leaves none with access, and the public view of designs and print reports, because the file store can stall
2. `HKEYS users:{uid}:index:{layouts|designs|baseplates|designVersions|folders|cutoutItems|cutoutFolders|settings}` → `del()` the files in batches, then whatever is left under `users/{uid}/`
3. Remove its published designs, likes, reports and print reports. Files go before the state that names them
4. Pull the supporter badge and the account's own wall record (`unlinkSupporterAccount`); step 6 releases a Ko-fi link
5. Leave every held mesh file's holder set (`releaseAllAccountMeshes`); the files are shared by content hash, so they stay. A mesh upload records its hold only while its session exists, so this must follow step 1
6. `DEL users:{uid}:*` (indexes, profile, indexUpdatedAt, tombstoneSweep, meshes, meshUsage, proposals) and the account's community sets, except those that name a leftover file. Then delete the Ask AI credits (`forgetLedger`): a payment adds some only while the profile key exists. The payment records stay, without the account. Then end newer sessions
7. End the grants again, and drop the copies kept before the writes of assistants (`revokeAllGrants`, `dropAccountVersions`). A pending code makes a grant and `keep` adds a copy only while the profile key exists, so this must follow step 6
8. Clear the session cookie, unless the body names the session

Step 4 leaves the **donor record** on the supporters wall, because it names no
user. The binding must go: it would keep the badge, and stop the same person from
linking again.

A file that cannot be deleted doesn't stop the cascade, but the answer is `500`. A repeat needs a new sign-in. It finds leftovers by the prefix, or by the state that step 3 kept. File deletes stop after 40 s, so the rest fits Vercel's 60 s limit.

## Testing

Each endpoint has a sibling test that runs the full state-write path, `userIndex` and `quota` included, on in-memory stubs of Redis and Blob.

```bash
pnpm exec vitest run api/sync api/_lib/userIndex api/_lib/quota
```

## Manual verification (post-deploy, with PR 2 cookie)

```bash
# After signing in via /api/auth/login/google in a browser,
# copy the __Host-gflt_session cookie and curl with it:

curl -H 'Cookie: __Host-gflt_session=…' \
     -H 'X-Requested-With: gflt' \
     -X PUT https://example.com/api/sync/layouts/abc-1234567 \
     -H 'Content-Type: application/json' \
     -d '{"layout": {...}, "modifiedAt": 1700000000000}'

curl -H 'Cookie: __Host-gflt_session=…' \
     https://example.com/api/sync/manifest

curl -H 'Cookie: __Host-gflt_session=…' \
     -OJ https://example.com/api/sync/export
```
