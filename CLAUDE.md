# CLAUDE.md

Gridfinity Layout Tool: React + TypeScript web app for 3D-printed drawer organizer layouts.

## Git & Quality

- **Main is protected** - all changes via PRs
- Pre-commit **blocks** on: lint-staged, module boundaries, design system, i18n (4 checks), exhaustiveness, component structure, doc drift
- Pre-commit **warns only**: missing tests, readme reminders. `test:affected` is commented out of the hook, so **no tests run at commit time** — CI is the gate

## Small bugs

In Andy's own sessions, not factory runs: do not fix a small bug, even an assigned one. Write a spec issue with `/queue`. Small: a clear expected result, up to 150 changed lines, no design decision. Keep features, design work, bugs from your open change, and fixes in `.github/`, `.claude/`, or Vercel config (the factory cannot publish them). `/bugfix` is for bugs that you keep.

## Docs

`pnpm run check:doc-drift` blocks backticked references to missing code, and growth
past a doc's size in `scripts/doc-budget.json`. That number lowers by itself. Growth
needs a higher one in the same commit. Put detail in the matching
`.claude/skills/*/SKILL.md` (loads on demand).

The two hand-authorable JSON formats (layouts, bin designs) live in
`docs/schemas/`; validate one with `pnpm run validate:json`.

## Code Style (Enforced)

| Required                      | Prohibited                |
| ----------------------------- | ------------------------- |
| `import type` for types       | `any` (use `unknown`)     |
| Explicit types                | `console.log`             |
| `useShallow` for multi-select | `var`, `==`               |
| `@/` path alias               | Non-null assertions (`!`) |

### Comments

One test, applied per comment: **could a capable model derive this by reading
the code?** If yes, delete it. What survives is the hidden constraint, the
subtle invariant, the workaround — never history, measurements, or a restatement
of the line below.

Do NOT match the comment density of surrounding code. Files still carrying dense
blocks predate the audit that established this test, and are not the standard.

## Core Architecture

Undo/redo (max 100) lives in `src/core/cqrs/undo/historyStore.ts`, captured automatically by the CQRS undo middleware.

### Critical Gotchas

Orientation facts that are cheap to state and expensive to get wrong:

1. **Coordinate System**: Grid (0,0) is **bottom-left**. `layers[0]` is bottom. UI reverses via `getDisplayLayers()`.
2. **Staging**: `layerId === '__staging__'` = off-grid stash. Auto-used when bins displaced.
3. **Half-Bin Mode**: 0.5 increments. Helpers: `snapToHalf()`, `snapToGrid()`, `isFractional()`. `HALF_BIN_SCALE = 2`.
4. **Multi-Layout**: Each layout stored by UUID (`gridfinity-layout-{uuid}`). Library index tracks metadata only.

Subsystem invariants live in `.claude/skills/`, which load on the matching task.
The geometry ones matter most, because their failures are invisible to
bounding-box, triangle-count and watertight assertions: see `geometry-debugging`
before trusting a passing mesh test.

### Result Type (`src/core/result/`)

Use `Result<T, E>` for fallible operations. Import `ok`, `err`, `isOk`, `isErr` from `@/core/result`.

Error types: `LayoutError`, `ValidationError`, `StorageError`, `ApiError`. Use `getUserMessage()` for display.

### Storage (`src/core/storage/`)

**Atomic ops (preferred):** `saveLayoutWithMetadata()`, `createLayoutEntry()`, `deleteLayoutWithEntry()`, `switchActiveLayout()`

Import from `@/core/storage` (public facade).

### CQRS (`src/core/cqrs/`)

See `src/core/cqrs/README.md` for architecture details, adding new commands/events, and migration guide.

## Testing

- **Convention:** Colocated sibling tests — `foo.ts` + `foo.test.ts` in the same directory
- **Infrastructure (`src/test/`):** `setup.ts`, `testUtils.ts`, `mocks/` — shared test utilities (stays centralized)
- `check-component-structure.sh` **blocks** (exit 1) when a staged uppercase-named `.tsx`/`.ts` under `src/**/components/` lacks its named folder or a sibling test on disk. `check-missing-tests.sh` covers everything else and only **warns** (always exits 0)
- Run `pnpm run test:coverage` before commit — nothing at commit time does
- **Test files are type-checked.** `tsconfig.test.json` is in the root `tsconfig.json` references, so `pnpm run typecheck` covers every `*.test.ts(x)`, `src/test/**`, `scripts/**`, `e2e/**` and `__kernel-tests__` file. Keep it that way — a test that does not type-check can assert against a property that does not exist and still pass.

## Debugging & Bug Fixing

- **Real dependencies only** — never substitute mocks/stubs for runtime libraries (brepjs, Three.js) to bypass setup issues. Fix the loading problem instead.
- **Reproduce first** — write or run a failing test before changing code.
- **Fix all layers** — bugs spanning UI → store → computation must be verified at each layer. Don't stop at the first fix that silences the visible symptom.
- **Geometry/math validation** — after any generation change, verify: output > 0, no NaN/Infinity, correct coordinate system (grid origin bottom-left, Y-up). Run scenario tests:
  ```bash
  pnpm run test:run src/features/generation/worker/generators/binGenerator.scenario
  ```
- **Coordinate transforms** — grid units ↔ mm conversions use `gridUnitMm` (42mm). Height units use `heightUnitMm` (7mm). Never mix unit systems.
- **Common traps**: stale closures in hooks (missing deps), `useShallow` omitted on multi-select.

## Environment Variables

**Vercel (required):** `BLOB_READ_WRITE_TOKEN`, `REDIS_URL`, `TOKEN_SALT`

**Sign-in (required):** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` — see `api/auth/README.md`. Vercel derives the OAuth redirect base automatically, but local dev must set `OAUTH_REDIRECT_BASE_URL` to the Vite origin: `getBaseUrl()` falls back to `https://localhost:3000`, so sign-in otherwise fails with a redirect URI mismatch.

**Optional:** `VITE_LIVEBLOCKS_PUBLIC_KEY`, `LIVEBLOCKS_SECRET_KEY`, `VITE_PUBLIC_POSTHOG_KEY`, `POSTHOG_API_KEY` + `POSTHOG_PROJECT_ID` (source-map upload in `scripts/vite-plugin-posthog-sourcemaps.ts`, production deploys only; skipped without them), `KOFI_VERIFICATION_TOKEN` (Ko-fi webhook; `/api/kofi-webhook` 503s without it), `COMMUNITY_PUBLISH_ENABLED` (server kill switch for community publishing; unset or anything but `true` makes the publish/update endpoints return 503), `COMMUNITY_ADMIN_TOKEN` (enables admin DELETE on community designs; unset disables it), `COMMUNITY_PRINTS_ENABLED` (kill switch for community print reports, the photo + settings + fit-verdict records on a published design; unset or anything but `true` makes every `/api/community/prints` method return 503. Off by default because prints carry user-submitted photos), `COMMUNITY_REQUIRE_DESCRIPTION` (description-required publish policy; default ON. Publish/update reject a design whose description is empty, under `COMMUNITY_DESCRIPTION_MIN_LENGTH`, or keysmash, unless this is set to the literal string `false`. The server is the final authority; not the `sensitive` type), `MESH_STORE_ENABLED` (kill switch for the mesh store; unset or anything but `true` makes `/api/meshes` return 503, and sync falls back to inline meshes), `MCP_SERVER_ENABLED` (kill switch; anything but `true` makes `/api/mcp` return 503), `MCP_DAILY_CALL_CAP` (default 20000; see `api/README.md`), `MCP_PHOTO_TRACE_ENABLED` (kill switch; anything but `true` keeps the photo scan tools off the MCP server), `BIN_FILES_ENABLED` (kill switch; anything but `true` makes `/api/bin-files` return 503), `BIN_FILES_DAILY_CAP` (default 300 new print files a day), `MCP_ACCOUNT_ACCESS_ENABLED` (kill switch for assistant sign-in; anything but `true` makes `/api/oauth/*` return 503; `staff` opens it to the account ids in `MCP_ACCOUNT_ACCESS_STAFF`), `CUTOUT_LIBRARY_SYNC_ENABLED` (kill switch for cutout library sync; unset or anything but `true` makes `/api/sync/cutoutItems` and `/cutoutFolders` return 503 and drops them from the manifest, so clients keep the library on the device), `SETTINGS_SYNC_ENABLED` (the same switch for `/api/sync/settings`, the print settings), `COMMUNITY_DESCRIBE_ENABLED`, `COMMUNITY_DESCRIBE_DAILY_CAP_USD` (Haiku description drafts; see `api/README.md`), `APP_ASSISTANT_STAFF` (account ids for `APP_ASSISTANT_ENABLED=staff`; see `api/README.md`), `ASK_AI_CREDITS_ENABLED`, `STRIPE_SECRET_KEY`, `STRIPE_CREDITS_PRICE_ID`, `STRIPE_WEBHOOK_SECRET`, `POSTHOG_PROJECT_SECRET_API_KEY`, `AI_ECONOMY`, `STRIPE_PASS_7_PRICE_ID`, `STRIPE_PASS_30_PRICE_ID`, `STRIPE_PASS_90_PRICE_ID`, `ANTHROPIC_SPARE_API_KEY`, `ASK_AI_SPARE_DAILY_CAP_USD` (a second key for Ask AI; see `api/README.md`), `ASK_AI_PAID_DAILY_CAP_USD` (Ask AI credits; see `api/README.md`), `PHOTO_TRACE_ENABLED` (AI photo trace; see `api/README.md`)
