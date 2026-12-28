---
name: auth-and-sync
description: 'OAuth sign-in (api/auth/: login, callback, me, logout, Arctic providers) and per-user cloud sync (api/sync/: layouts, designs, manifest, export, account; src/core/sync/ engine). Use when debugging sync 401/403/409/410/413/424, forced sign-out, LWW conflicts, tombstone resurrection, manifest 304/If-Modified-Since staleness, index↔blob drift (pnpm sync-admin), GOOGLE_/GITHUB_CLIENT_ID / OAUTH_REDIRECT_BASE_URL env, or the __Host-gflt_session cookie.'
---

# Auth & Cloud Sync

Read `api/auth/README.md` and `api/sync/README.md` first — they document endpoints, cookies, session lifecycle, CSRF layers, LWW/tombstone rules, quotas, and the account-deletion cascade. This skill covers the client engine and operations. Shares and Liveblocks are a separate anonymous subsystem — see the **share-api-collab** skill.

Sync is live in production and has no Labs flag.

## When to use

- Sync requests failing: 401 (session), 403 (CSRF), 409 (LWW/other account), 410 (tombstone), 413 (quota), 429 (rate limit), or users spontaneously signed out.
- Changing anything under `api/auth/`, `api/sync/`, `api/_lib/session.ts`, `api/_lib/userIndex.ts`, or `src/core/sync/`.
- Cloud data integrity questions: index↔blob drift, orphan blobs, stale tombstones — the `pnpm sync-admin` toolkit.
- OAuth provider setup or auth env vars on a new environment.

## Mental model

1. **Session** = opaque 64-hex token in the `__Host-gflt_session` cookie (`gflt_session` unless `VERCEL_ENV` is `production` or `preview`: `api/_lib/cookies.ts`), validated by exact-match Redis lookup in `requireSession()` (`api/_lib/session.ts`). Every `api/sync/*` handler calls it. 401 means no/expired session; **403 means CSRF** — cross-origin, or a non-safe method missing the `X-Requested-With: gflt` header.
2. **Every client call to `/api/sync` except the tab-close beacon goes through `apiFetch`** (`src/core/sync/apiFetch.ts`): it adds `credentials: 'include'` + the CSRF header, and on a 401 dispatches the `gflt:forced-sign-out` window event, unless the call sets `suppressForcedSignOut` or started under an earlier account. `useSessionLifecycle` (`src/core/sync/session/useSession.ts`) then clears the outbox, except deletes that name an account, calls `resetPullState()`, and flips to anonymous. The edits stay on the device, and the next sign-in merge sends what the account lacks or holds older. A raw PUT or DELETE gets 403. Use `apiFetch` for a GET too: it handles 401s.
3. **Push path**: store subscriptions → adapters (`src/core/sync/adapters/layoutAdapter.ts`, `designAdapter` from `@/features/bin-designer`) → IndexedDB outbox (`outbox.ts`: one entry per (kind, id), newest snapshot wins, `MAX_ATTEMPTS = 8`, backoff 1s→64s) → `engine.ts` PUTs/DELETEs. A 429, `ACCOUNT_MISMATCH`, a push with no answer (no network), and an item or answer that this device cannot read or store spend no attempt (`unspentRetries`; `Retry-After` wins). Payload is re-read from the adapter at push time, never from the queue: `preparePush` if the adapter has one, else `get()`. A `defer` plan or a `424` (the payload names mesh files the account lacks; the **mesh-storage** skill) backs off like a 5xx instead of dropping the entry. Open tabs share the outbox; `otherTabs.ts` decides which one sends (a lock, 5 s grace).
4. **Pull path**: `poller.ts` fetches `/api/sync/manifest` every 45s while visible (`triggers/usePeriodicPoll.ts`), sending `If-Modified-Since` as a **millisecond number, not RFC 1123** — the server compares it to `users:{uid}:indexUpdatedAt`, one Redis GET on the 304 hot path. Each index write in `api/_lib/userIndex.ts` raises that key. After a change outside that file, an open page gets 304 and keeps old data until the next index write or a reload. Account deletion deletes the key, which gives a full answer.
5. **Conflicts**: server LWW on `modifiedAt`. Remote newer → 409 with the stored envelope; the engine applies it and emits `remote-replaced-local` (toast). A layout, design or baseplate saved later than that copy stays (`onKeptLocal`) and is pushed next. Equal-ms tie → deterministic canonical-JSON SHA-256 tiebreaker (`api/_lib/lwwTiebreaker.ts`) so concurrent devices converge. Tombstone `deletedAt >= modifiedAt` → 410; the client drops the entry ("deleted elsewhere" toast) and only a fresh edit resurrects. LWW gates run **before** quota so rejected writes never consume a slot. A 409 `ACCOUNT_MISMATCH` is no conflict: another account is signed in. The entry stays queued, and the page refreshes its session (`waitForAccount`).
6. **Sign-in boot**: `App.tsx` lazy-mounts `src/shell/sync/SyncSessionMount.tsx`, which runs `runClaim` (`claim.ts`), the local↔cloud merge, **before** `engine.start()` and any pull (`pullState.claiming`). With local data of another `gflt-last-signed-in-user`, it shows `AccountMismatchDialog`. Each outbox entry names the account of its page (`userId`). A page reads only entries of its own account, and sends that name in `X-Sync-Account`. An entry from an older version names none, and can go to whoever signs in. The order limits that and protects local data: discard clears the outbox first, merge drops deletes that name no account (only if `gflt-last-signed-in-user` is another account), the claim notes the userId, `engine.listen()` queues changes. Each merge that gets the manifest drops deletes older than the account's copy. Tabs share sessions via `BroadcastChannel('gflt-session')`.
7. **Gated kinds** (`src/core/sync/servedKinds.ts`): `cutoutItems` and `cutoutFolders` (`CUTOUT_LIBRARY_SYNC_ENABLED`) and `settings` (`SETTINGS_SYNC_ENABLED`) sync only while the manifest lists them. Claim and pull skip a kind the manifest leaves out, the engine holds its entries without spending an attempt, and the first manifest that lists it queues what the server lacks.
8. **Server env** (see the auth README table): `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `REDIS_URL`, `BLOB_READ_WRITE_TOKEN` (items at `users/{uid}/{kind}/{id}.json`, mesh files at `meshes/{hash}`), `TOKEN_SALT` (sign-in answers 503 without it), optional `OAUTH_REDIRECT_BASE_URL` (falls back to `getBaseUrl()` in `api/_lib/shared.ts`, Vercel-derived).

## Recipes

### Change a sync endpoint / add a synced field

1. Server: each kind's `[id].ts` is a config for `createSyncResourceHandler` (`api/sync/_lib/resourceHandler.ts`), which runs the checks and writes in order. Put a kind's rules in its config (`buildPut` for a PUT). Other endpoints start with `requireSyncContext`. Keep `.js` extensions on relative imports (Vercel ESM — see share-api-collab).
2. `buildPut` sanitizes the payload. Layouts and bin designs use the share validators, `validateShareLayout` and `validateDesignerShare`, which drop unknown layout fields and unknown top-level params. A new layout field must land in `api/_lib/validation.ts` (share-api-collab recipe), and a new param in `ALLOWED_PARAM_KEYS` (`api/_lib/designerValidation.ts`). `sizeBytes` in the index must be measured on the **sanitized** payload or quota accounting drifts (sync-admin flags `sanitization_drift` or `index_size_undercount`).
3. Client: `src/shared/sync/syncAdapters.ts` lists the adapters; `normalizeIncomingLayout` in `layoutAdapter.ts` heals legacy blobs missing `notes`/`label` — new required fields need the same treatment, old envelopes serve forever.
4. A layout, design or folder PUT declares `schemaVersion` (`src/core/sync/payloadKey.ts`), and the server stores it (1 if unknown). Other kinds stay at 1. No migration registry exists. If an older copy without your field must not clear it on a device, raise `SCHEMA_VERSION` in the handler and its mirror in `payloadKey.ts`, still accept the older numbers, and keep the local value in the adapter (see `restoreStrippedFields`).

### Exercise the flow end-to-end

`pnpm run dev` does not serve `/api` (no vite proxy) — runtime verification means a Vercel preview deploy (or `npx vercel dev`; not a project dep). Set up OAuth apps per the provider walkthroughs in `api/auth/README.md`, then sign in via the UserDock (`src/shared/components/UserDock/UserDock.tsx` → `signInUrl('google'|'github')`) or hit `/api/auth/login/google` directly. Curl recipes for the sync endpoints (copying the session cookie) are at the bottom of `api/sync/README.md`.

### Diagnose index↔blob drift

```bash
vercel env pull .env.production.local
pnpm sync-admin audit --suggest        # findings + inline fix commands
pnpm sync-admin user <uid>             # one user's blobs/entries/tombstones
pnpm sync-admin suggest drift          # emits reviewed-then-pasted fixes
```

`scripts/sync-admin/` is read-only against production; mutations only ever print as shell commands. The finding-kind table and shared flags are in `scripts/sync-admin/README.md`. It re-runs each handler's `buildPut` (its `resource` export) on stored payloads, so validator changes retroactively reclassify them: run `audit` after tightening validation.

## Verification

```bash
pnpm run test:run api/auth api/_lib/session api/_lib/cookies     # auth surface
pnpm run test:run api/sync api/_lib/userIndex api/_lib/quota api/_lib/lwwTiebreaker
pnpm run test:run src/core/sync                                 # engine/poller/claim/session
pnpm run typecheck
```

API tests run in the `unit` (node) vitest project and mock Redis/Blob at the edges only — `userIndex`/`quota` run against an in-memory stub without Lua. `userIndex.integration.test.ts` tests the index scripts, and skips without `REDIS_TEST_URL` (CI sets it). Real 401/CSRF/cookie behavior only shows on a preview deploy.

## Traps

| Symptom                                                 | Cause                                                                                                                                 | Fix                                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Every sync call 401s; user flips to anonymous           | Forced sign-out: a 401 drops queued saves + session (by design, mental model 2)                                                       | Find the 401's source: expired 30-day session, or Redis flush/`REDIS_URL` rotation (all sessions live in Redis — rotation signs everyone out) |
| 403 `Missing CSRF header` / `Forbidden origin`          | Request bypassed `apiFetch`, or cross-origin call                                                                                     | Route through `apiFetch`; the deployment never grants CORS, so cross-origin is unsupported                                                    |
| `/api/auth/me` says anonymous despite a fresh sign-in   | Wrong cookie name: `VERCEL_ENV` sets it (mental model 1), and `__Host-` requires HTTPS                                                | Expected (`api/_lib/cookies.ts`); also check `readSession`'s expiry + `users:{uid}:profile` existence                                         |
| Save loops 409 between two devices                      | Equal-ms writes hit the tiebreaker; one side must lose                                                                                | Expected — loser applies the stored envelope and stops. A _persistent_ loop means something re-enqueues without bumping `modifiedAt`          |
| 410 on save; item vanished locally                      | Deleted on another device after this edit's `modifiedAt`                                                                              | By design: re-edit (bumps mtime) to resurrect. `claim.ts` handles the local-newer-than-tombstone case by pushing                              |
| 413 on save                                             | Per-kind quota (`api/_lib/quota.ts`)                                                                                                  | Engine drops the entry + quota toast; user deletes items. Tombstones don't count                                                              |
| Beacon flush on tab close never lands (405 server-side) | `sendBeacon` always POSTs; sync handlers allow GET/PUT/DELETE only (`useBeaconFlush.ts` vs `api/_lib/method.ts`)                      | Durable delivery is actually the outbox replay on next visit. Flag to a maintainer before "fixing" either side                                |
| An open page gets 304 and keeps old data                | Index changed outside `api/_lib/userIndex.ts` (mental model 4)                                                                        | The next index write or a reload repairs it. `pnpm sync-admin audit` compares entries with blobs, but does not read `indexUpdatedAt`          |
| OAuth callback 400 `Invalid OAuth state`                | State cookie (10-min TTL) expired mid-consent, cookies blocked, or callback URL host ≠ login host                                     | Retry; verify provider redirect URI matches `OAUTH_REDIRECT_BASE_URL`/`getBaseUrl()` exactly                                                  |
| Sign-in 429 or 503 in production                        | 429: too many attempts, or Redis down / no `REDIS_URL` (limiter denies all). 503: no `TOKEN_SALT`, or the old session did not end     | Restore Redis or the variable; don't weaken the `VERCEL_ENV === 'production'` branches                                                        |
| New user inherits prior user's pending pushes           | Entry with no `userId` (mental model 6), or broken claim-before-start (`SyncSessionMount.tsx`) or clear-outbox-first (`wipeLocal.ts`) | Never reorder those; both carry explanatory comments                                                                                          |

For deploy/env plumbing see **release-and-ci**; for the shared validators, Redis conventions, and `.js`-extension rule see **share-api-collab**.
