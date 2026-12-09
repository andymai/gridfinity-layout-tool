---
name: share-api-collab
description: Cloud share API (api/share.ts, api/share/[id].ts, api/_lib/*) and Liveblocks collab (api/liveblocks-auth.ts, src/liveblocks.config.ts, src/shell/Collab/). Use when changing share validation/rate limits/content filter, adding an /api endpoint, debugging 429/503/409/CONTENT_BLOCKED, "Missing user ID" Liveblocks auth failures, read-only collab rooms, stale shared layouts, TOKEN_SALT/REDIS_URL env issues, or presence fields.
---

# Share API & Liveblocks Collab

Read `api/README.md` first — it accurately documents the share lifecycle, Redis key table, CAS lock, and share-ID formats. This skill covers only what it omits. `api/auth/` and `api/sync/` (OAuth + per-user sync) have their own READMEs and are separate subsystems.

## When to use

- Changing share validation limits, the content filter, rate limits, or adding an `/api` endpoint.
- Debugging share failures (429, 503, 409, 401, CONTENT_BLOCKED) or Liveblocks auth/permission problems.
- Touching owner auto-sync, presence, or anything under `src/shell/Collab/`.

## Mental model

- Shares are anonymous: payload lives in a Vercel Blob at `shares/{id}.json`, served via **public CDN URL**. Never put `deleteTokenHash`, `reportCount`, or `lastAccessedAt` in blob payloads — everything in `ShareData` is world-readable. Secrets live in Redis via builders in `api/_lib/redisKeys.ts` (`share:hash:{id}` etc.).
- The client supplies the share ID: the layout's id, or a fresh one when a POST 409s (a share it holds no token for owns that id). The share's id lives in `entry.cloudShare.id`; routing, owner detection (`CollabProvider.tsx`, matches `cloudShare.id` only) and "Shared with me" dedup accept either.
- `blob put({allowOverwrite: false})` in `api/share.ts` is THE atomic creation lock; Redis hash write follows, with blob rollback on failure (see `git show 7920a7d58` — the MED-1 race fix). `allowOverwrite` must stay `false`.
- `hashToken()` in `api/_lib/shared.ts` computes SHA-256(TOKEN_SALT + token). The salt is effectively part of the stored data: rotating it makes every existing share permanently un-updatable and un-deletable. It throws if TOKEN_SALT is unset.
- Room permission comes from `resolveSharePermission`: Redis `share:permission:{id}` first, else the blob's `metadata.permission`. A write that sets no permission keeps the one of the blob it replaces, and only that blob's body or `share:permissionVersion:{id}` proves it (`keptPermission` in `api/share/[id].ts`). Never prove it from `share:permission:{id}`: its record lands after the blob write, so a revoke can come back. `api/liveblocks-auth.ts` maps edit→`['*:write']`, view→`['*:read']`. The client-supplied `userId` is NOT a privilege boundary. Scopes replaced deprecated `session.FULL_ACCESS`/`READ_ACCESS` (`git show 6cfb2160d`).
- Delete tokens never enter Liveblocks storage — only the owner's local library holds the token, which is why cloud persistence is owner-only. `useOwnedShareSync.ts` (5s debounce) saves the owner's local edits. In a room, `useCloudShareAutoSync.ts` (1s debounce) saves the room's layout after any change, from anyone, then stamps the save in the room's `metadata` (`linkUpdatedAt`, `linkFingerprint`). On join, `resolveJoin` keeps the room unless the copy comes from a later link revision and the room has no unsaved edits. The room holds the owner's design ids. A visitor keeps the share's designs under its own ids (`restoreSharedDesigns` returns the map), so `useCollabSync` passes every layout through `roomDesignIds`.

**Env:** rate limiting reads `REDIS_URL` via ioredis (`api/_lib/rateLimit.ts`). Server vars: `BLOB_READ_WRITE_TOKEN`, `REDIS_URL`, `TOKEN_SALT`, optional `LIVEBLOCKS_SECRET_KEY`; client needs `VITE_LIVEBLOCKS_PUBLIC_KEY` (unset → stub hooks, collab silently off).

**No local /api runtime:** `pnpm run dev` does not serve `/api` (no vite proxy). Verification = colocated vitest tests (`vi.mock` of `@vercel/blob` and ioredis) + Vercel preview deploys (or `npx vercel dev`; the CLI is not a project dep).

## Recipes

### Change a validation limit / add a validated field to shares

1. Edit `SHARE_CONSTRAINTS` + the Shape interface + type guard + sanitization in `api/_lib/validation.ts`. Server limits must equal or be stricter than client constants in `src/core/constants.ts` — divergence lets a peer persist a layout the recipient's CQRS Zod schema rejects (see the `HEIGHT_MIN` comment there).
2. Sanitization strips unknown fields: a field you don't copy into the sanitized return object silently disappears from every share. Sanitized bins must always emit `label: ''` and `notes: ''` — never `undefined` — the 3D view calls `bin.notes.trim()` on fetched shares and crashes otherwise (comment at `api/_lib/validation.ts:76`).
3. User-visible text fields must be added to `filterLayoutContent()` in `api/_lib/contentFilter.ts`.
4. Client read path: `validateImport` (`src/shared/utils/validation.ts`, used by `fetchShare` in `src/core/api/share.ts`) must accept the field.
5. New fields must be optional on read — shares created before the field exists keep serving their old bodies. `vite.config.ts:140` also declares a 7-day StaleWhileRevalidate `shared-layouts` cache for `GET /api/share/{id}`, but its urlPattern (`[a-zA-Z0-9]+$`) matches only legacy hyphen-free 12-char IDs — UUID and base36 shares are never SW-cached (likely unintended; flag to a maintainer before relying on either behavior).
6. Update `api/_lib/validation.test.ts` (and `src/core/api/share.test.ts` if the response shape changed).

### Add a new API endpoint

1. Create the file under `api/` (Vercel file-based routing; `[id].ts` for dynamic segments). Copy the handler/OPTIONS/method pattern from `api/share.ts`. Vercel deploys each `.ts` file under `api/` as a function unless a path name starts with `_`: helpers go in `api/_lib/`.
2. All relative imports inside `api/` must keep the `.js` extension (`'./_lib/rateLimit.js'`) — Vercel's Node ESM runtime requires it even though vitest and tsc tolerate omission.
3. Add a `RateLimitAction` to `RATE_LIMITS` in `api/_lib/rateLimit.ts`; call `checkRateLimit(getClientIP(req), action)` first; return 429 with `ErrorCode.RATE_LIMITED`.
4. New Redis keys go through a builder in `api/_lib/redisKeys.ts`. Error bodies are `{ error, code }` with codes from `ErrorCode` in `api/_lib/shared.ts`.
5. New custom request header? Add it to `Access-Control-Allow-Headers` in `vercel.json` (statically pinned; currently `Content-Type, x-delete-token`) or browsers strip it at preflight.
6. Colocated `.test.ts` mocking `@vercel/blob`/ioredis (copy `api/liveblocks-auth.test.ts`). Client wrapper in `src/core/api/` returning `Result<T, ApiError>`; map new codes in `src/core/api/mapApiError.ts` (`mapApiErrorResponse`).

### Extend the content filter

1. Edit `BLOCKLIST` / `HARMFUL_PATTERNS` in `api/_lib/contentFilter.ts`. Blocklist terms: lowercase ASCII in normalized form — matching runs after NFKD + zero-width strip + confusable folding + 0/1/3/4 leetspeak folding. `HARMFUL_PATTERNS` deliberately test RAW text (the zalgo detector needs the combining marks normalization strips) — do not "fix" that asymmetry.
2. Do not add confusable digit mappings beyond 0/1/3/4 (corrupts names like "Bin 1/4 inch", see the comment above `CONFUSABLE_TO_LATIN`). `BLOCKLIST` matches whole words, so list each inflected form ("spics"). `ANYWHERE_TERMS` match with separators removed; add one only if no locale string or vocabulary label contains it.
3. Test both the plain term and a homoglyph/zero-width bypass in `api/_lib/contentFilter.test.ts`.
4. The filter also gates designer shares, community publishing, print reports and assembly labels, never existing blobs. A new layout text field needs a `ContentField` and its message key in `useCloudShare.ts`.

### Add a presence field (cursors/selection/hints)

1. Add to `UserPresence` (or `InteractionHint`) in `src/liveblocks.config.ts`; the room context is `createRoomContext<any, any>` with typing pinned by the hook re-export casts — update those casts if signatures change.
2. Set `initialPresence` in `src/shell/Collab/CollabProvider/CollabProvider.tsx`; publish via `useUpdateMyPresence`.
3. Consumers (`CollabCursors`, `CollabSelectionRings`, `CollabGhosts`, `ParticipantsPanel`) use safe wrapper hooks that return stubs when Liveblocks is unconfigured — new consumers must tolerate empty/null returns.
4. Presence is ephemeral; `api/liveblocks-auth.ts` never validates it. Persistent `LiveblocksStorage` fields need a manual `metadata.version` bump — no migration registry exists.
5. Manual check: two browsers on a deploy preview, an 'edit' share, both on `/l/{shareId}`.

## Verification

```bash
pnpm run test:run api                            # all API unit tests (node env)
pnpm run test:run api/_lib/validation.test.ts     # after limit/shape edits
pnpm run test:run api/_lib/contentFilter.test.ts  # after filter edits
pnpm run test:run src/core/api                   # after client fetch/error-mapping edits
pnpm run test:run src/shell/Collab               # after presence/collab edits
pnpm run typecheck                               # api/ has its own tsconfig.api.json
```

`api/share.ts` and `api/share/[id].ts` have no sibling tests, and `api/**` + `src/shell/Collab/**` are coverage-excluded (`vitest.config.ts`) — green coverage proves nothing about endpoints. Runtime behavior only shows on a preview deploy. For test workspace details see the testing skill; for the PR/deploy path see the release-and-ci skill.

## Traps

| Symptom                                                    | Cause                                                                                                                                                                              | Fix                                                                                                                                                                                                                              |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every share op 429s (or POST 503s) in production           | Redis down / `REDIS_URL` unset — rate limiter fails closed in production; POST refuses shares whose token hash can't persist                                                       | Restore Redis; never weaken the fail-closed branches (`api/_lib/rateLimit.ts:118`, `api/share.ts:122`)                                                                                                                           |
| Local dev: rate limiting seems absent                      | No Redis + `VERCEL_ENV !== 'production'` → allow-all by design                                                                                                                     | Expected; production denies instead                                                                                                                                                                                              |
| All OLD shares 401 on PUT/DELETE, new ones fine            | TOKEN_SALT rotated or differs between envs                                                                                                                                         | Restore original salt; no recovery for hashes made with a lost salt                                                                                                                                                              |
| Share endpoints 500 on any token op                        | TOKEN_SALT unset — `hashToken` throws                                                                                                                                              | Set TOKEN_SALT in Vercel env                                                                                                                                                                                                     |
| CONTENT_BLOCKED on innocent layout                         | A note/label contains a URL, 11+ repeated chars, or 5+ combining marks — `HARMFUL_PATTERNS` blocks all on raw text                                                                 | By design; change patterns deliberately with tests, not as a "bug fix"                                                                                                                                                           |
| POST 409 "share with this ID already exists"               | A share already holds the layout's id and this device has no `entry.cloudShare` for it (with one, `useCloudShare` PUTs instead)                                                    | `createShare` retries once under a fresh id; a second 409 surfaces. Never flip `allowOverwrite`                                                                                                                                  |
| Liveblocks auth 400 "Missing user ID" on every join        | `authEndpoint` in `src/liveblocks.config.ts` changed to a URL string — SDK then POSTs only `{room}`                                                                                | Keep it a function POSTing `{room, userId}` (comment at line 98)                                                                                                                                                                 |
| Everyone read-only despite 'edit' share                    | Share was created 'view', or scopes changed                                                                                                                                        | Check Redis `share:permission:{id}`, then `metadata.permission` in the blob, and `session.allow` at `api/liveblocks-auth.ts:172`                                                                                                 |
| Viewer sees stale layout after owner edit                  | Auto-sync hadn't fired (5s debounce; staging-only edits never change `roomLayoutFingerprint`); only for legacy 12-char IDs can the SW `shared-layouts` cache (7d) also serve stale | Wait out the debounce / make an on-grid edit; staging exclusion is by design (`src/shared/utils/roomLinkStamp.ts`) — though when a sync fires, the FULL layout including staging bins uploads. Hard reload only helps legacy IDs |
| PUT of designer-share params fails validation              | `api/share/[id].ts` PUT only knows the layout schema (`validateShareLayout`); designer shares get permission-only PUTs                                                             | By design: delete + re-create, or add a designer branch to `handlePut` mirroring `api/share.ts`                                                                                                                                  |
| Tests pass, deployed function crashes ERR_MODULE_NOT_FOUND | Relative import in `api/` missing `.js` extension                                                                                                                                  | Match existing style (`'./lib/shared.js'`)                                                                                                                                                                                       |
| Auth userId ≠ presence userId                              | localStorage key `gridfinity-user-id` is read by BOTH `src/liveblocks.config.ts` and `CollabProvider.tsx` via separate implementations                                             | Keep the two in sync                                                                                                                                                                                                             |

Also: `isValidShareId` accepts three legacy formats — tightening it bricks old links. `getClientIP` trusts the leftmost `x-forwarded-for` (safe only because Vercel overwrites the header). `api/ml-telemetry.ts` deliberately duplicates `getRedis` and returns 200 even on storage errors so clients never retry-storm — don't unify it with `lib/rateLimit.ts`. `api/report/[id].ts` is intentionally toothless (manual-review logs at threshold 5, no automated takedown; its header comment requires CAPTCHA/unique-IP work first). ML telemetry event conventions belong to the analytics-and-labs skill.

## Moderation binds to content, not to the account

Three habits sit behind most of the API's security defects.

**Moderation state on a design's card hash is state the owner can shed.** DELETE and PUT
block a reset, but re-publishing the payload or deleting the account purges the card,
the reports and the reasons, and the dedupe checks only match LIVE designs, so the
hidden original is invisible to them. Every takedown path therefore writes a
`communityModeratedContentKey()` tombstone keyed by CONTENT, with no user identifier so
account deletion stays a real erasure. Only an admin restore lifts it. The same applies
to prints.

Relatedly, a response varying for a hidden vs. missing design is a takedown oracle even
when both are 200s. `unlike` leaked the like count this way, because the Lua toggle
reads the count off the card hash whatever the status.

**A format check is not a cardinality check.** A strict-looking key regex still
describes an infinite key space (`VALID_BIN_SIZE_REGEX` admits `1x1x1.1`, `1x1x1.11`,
...), and every distinct key becomes a Redis hash field. Any map written to Redis needs
a `MAX_*_ENTRIES` bound alongside its pattern, and a server cap that rejects needs a
matching client cap that truncates, or honest oversized payloads are silently dropped.

**A new text field is unmoderated until listed.** `collectDesignText` moderates a string
only if its key is in `TEXT_BEARING_KEYS`, and the designer validators accept text
fields whether or not they are listed, so adding a `BinParams` text field without adding
its key ships an unmoderated public surface. Strings inside arrays carry their ARRAY's
key, not an index.
