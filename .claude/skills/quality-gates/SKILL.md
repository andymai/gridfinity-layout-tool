---
name: quality-gates
description: Every commit gate and its legitimate unblock — .husky/pre-commit scripts, .claude/hooks PreToolUse blockers, custom lint rules (no-init-time-imported-call, React.lazy ban, GRID_SIZE arithmetic ban), the React Compiler lint (preserve-manual-memoization, refs), pnpm quality, size-limit budgets. Load when a `git commit` is blocked ("Switch is not exhaustive", "without justification", "VIOLATION features/A → features/B", "must be in a named folder"), when pnpm run size fails, or before pushing.
---

# Quality Gates

## When to use

- A `git commit` was just blocked and you need the legitimate fix (never `--no-verify`).
- You are about to push and want to know what pre-commit did NOT check.
- oxlint rejects code with a project-specific rule (`local/no-init-time-imported-call`, React.lazy ban, GRIDFINITY arithmetic ban).
- `pnpm run size` / CI `size:check` fails a bundle budget.

## Mental model

Four independent gate layers; each catches things the others miss:

| Layer                      | Trigger                    | Source of truth                                                                                                                                                                                                                                            |
| -------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. lint-staged             | any `git commit`           | `package.json` `lint-staged` block (oxlint --fix, eslint for the i18n rule, oxfmt on staged files)                                                                                                                                                         |
| 2. Husky scripts           | any `git commit`           | `.husky/pre-commit` — boundaries:staged, design-system:staged, code-ratchet:staged, 4× i18n, component-structure, whats-new, user-docs, doc-drift (if a `.md` is staged); warn-only: missing-tests, readme-reminders                                       |
| 3. Claude PreToolUse hooks | Claude typing `git commit` | `.claude/settings.json` — blockers (exit 2): `a11y-check.sh`, `suppression-guard.sh`, `dangerous-patterns.sh`, `result-exhaustion-check.sh`, `union-exhaustiveness-check.sh`; warn-only: `coverage-check.sh`, `pre-pr-review.sh` (fires on `gh pr create`) |
| 4. CI                      | push/PR                    | `.github/workflows/ci.yml` — see the release-and-ci skill                                                                                                                                                                                                  |

Key facts:

- **Pre-commit runs neither tsc nor vitest** (`test:affected` is commented out in `.husky/pre-commit`). **knip runs nowhere in CI.** So "hooks passed" ≠ "CI will pass". Before pushing, always run `pnpm run quality` (typecheck + lint + knip) and `pnpm run test:run`.
- All grep-based gates read `git diff --cached` only. An unstaged fix does not count — `git add` it first. Exception: the component-structure check looks for the sibling test on disk, not in the index. The hooks skip test files (`*.test.*`), which get relaxed lint rules. In a merge of `origin/main`, `dangerous-patterns.sh` and `a11y-check.sh` skip main's unchanged files.
- There is no pre-push hook. Main is protected; everything lands via PR.
- PostToolUse hooks (`use-shallow-check`, `effect-cleanup-check`, `auto-format`, `geometry-sanity-check`) are informational — they never block, and `post-edit-test.sh` is on disk but not wired, so tests do not auto-run after edits.

## Custom lint rules (.oxlintrc.json)

| Rule                                                                                  | Intent                                                                                                            | Unblock                                                                                                                                                                        |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `local/no-init-time-imported-call` (`eslint-rules/no-init-time-imported-call.js`)     | Top-level `const x = fn(importedY)` can capture `undefined` under chunk-level static-import cycles (#1466, #1558) | Lazy singleton: `let cached; export function getX() { return (cached ??= fn(importedY)); }`                                                                                    |
| React.lazy ban (`local/restricted-syntax` + `no-restricted-imports`)                  | Raw `lazy()` leaks chunk-load failures to PostHog as unhandled rejections                                         | Use `lazyWithRetry()` from `src/shared/utils/lazyWithRetry.ts`                                                                                                                 |
| `GRIDFINITY.GRID_SIZE` / `GRIDFINITY_SPEC.GRID_SIZE` arithmetic ban                   | Direct math locks to 42mm, ignoring user-configured `gridUnitMm`                                                  | Thread params through `src/shared/utils/binDimensions.ts`                                                                                                                      |
| `import/no-cycle` (`ignoreTypes`: an `import type` never counts)                      | A module in a cycle can read another before it has run                                                            | Import from the file that defines the name, not a barrel; move a shared helper to its own file; or have the caller pass the dependency in, as `connectLibraryPersistence` does |
| `i18next/no-literal-string` (JSX text, templates, and the props listed in the config) | User-facing strings must go through `t()`                                                                         | Add a key (see i18n-changes skill); legit literals (units, brand names, shortcuts) go in `UNTRANSLATED_WORDS` in `eslint.config.js`, not a suppression                         |
| `boundaries/dependencies`                                                             | Feature slices must not import each other                                                                         | See boundary trap below; details in the feature-slices skill                                                                                                                   |

An oxlint override **replaces** a rule's options instead of merging them: the React.lazy guard is deliberately duplicated into every override that redefines `local/restricted-syntax`/`no-restricted-imports`. ESLint runs only `i18next/no-literal-string` (`eslint.config.js`), because that rule needs TypeScript types. If you edit one copy, edit them all.

## Unblock playbook (symptom → fix)

**"Switch is not exhaustive. Cases not matched: ..."** — oxlint's `typescript/switch-exhaustiveness-check`, which reads the type itself, so it covers every union. Add the missing `case`s, also the ones with nothing to do. A `default` satisfies it too, but then a new member passes unseen. `.claude/hooks/union-exhaustiveness-check.sh` ("switch on `<Type>` missing cases") is an older check with its own list of six unions; it needs bash 4, so on a Mac it passes everything.

**"Use @ts-expect-error instead of @ts-ignore" / "without justification"** — `.claude/hooks/suppression-guard.sh`. `@ts-ignore` and `@ts-nocheck` are banned outright. Every `@ts-expect-error` / `oxlint-disable*` / `eslint-disable*` needs a justification matching `TECH-DEBT:`, `#123`, `GH-123`, `TODO(name):`, or `-- reason`. Prefer fixing the error; otherwise: `// @ts-expect-error TECH-DEBT: reason` or `// oxlint-disable-next-line rule -- TECH-DEBT: reason`. Only `i18next/no-literal-string` takes `eslint-disable*`: ESLint reports a disable comment that names a rule it does not load.

**"VIOLATION features/A → features/B"** — `scripts/check-module-boundaries.sh --staged`. Move the shared code to `@/shared`, invert the dependency via props, or load the target lazily. The bash script and oxlint allow the same four edges (`ALLOWED_CROSS_FEATURE`), but bash accepts only a barrel import on them and cannot see a dynamic import. So a deep static import on an allowed edge can pass lint and still block at commit. A genuinely new integration edge needs BOTH `ALLOWED_CROSS_FEATURE` in `scripts/check-module-boundaries.sh` and the matching policy in `.oxlintrc.json`.

**"must be in a named folder" / missing sibling test** — `scripts/check-component-structure.sh` (blocking, exit 1): any staged uppercase-named `.tsx`/`.ts` under `src/**/components/` must live at `components/<Name>/<Name>.tsx` with a sibling `components/<Name>/<Name>.test.ts(x)` existing on disk when you commit (create it alongside the component — conventionally in the same commit). Lowercase basenames, `index`/`types`/`constants`, and `__tests__/` are exempt.

**Raw `<button>` / `<select>` / checkbox blocked** — `scripts/check-design-system-usage.ts` (parses the JSX). Import `{ Button, IconButton, Select, Input, Checkbox }` from `@/design-system`. Text `<input>` is reported but does not block, pending a ~50-site migration. `scripts/design-system-allowlist.txt` exists for temporary exceptions but is empty — migration is complete; do not repopulate it casually.

**"New silent catches" / "New `as unknown as` casts"** — `scripts/check-code-ratchet.ts`. Bind the error and report it, or say in a comment inside the catch why it is safe to drop. Give a cast value its real type, or narrow it. `scripts/code-ratchet.json` holds the counts per file. A file fails only when the total grew too, so moved code passes. Run `pnpm run check:code-ratchet --update` to record a lower count, or a cast that has to stay; the hook never writes the file.

**a11y / dangerous-pattern / Result findings from Claude hooks** — `.claude/hooks/a11y-check.sh` (tabIndex without role, onClick on div/span without role/tabIndex, empty aria-label), `dangerous-patterns.sh` (unguarded `JSON.parse`/`localStorage`, `innerHTML=`, `eval`, `new Function`, hardcoded 32+-char secrets, sync XHR, mock/stub declarations in production code), `result-exhaustion-check.sh` (calls to layout-store functions like `addBin`/`updateBin`/`deleteBin`/`loadLayout` whose `Result` is never passed to `isOk`/`isErr`). Fix the flagged line: add role + keyboard handling, wrap parse in try/catch or use `src/core/storage`, check the Result. These are greps and can false-positive — restructure so the pattern no longer matches; never bypass.

**`react(preserve-manual-memoization)` or `react(refs)` on lines you did not change**: the React Compiler lint. Two causes recur:

- A field named `current` reads as a ref, also on a plain state object. Rename the field.
- A plain helper that returns an object, called at a hook's top level, can make later `useCallback`s fail on other dependencies. Call it inside `useMemo`.

The rules sit in an override for files in the repo, so a copy linted from the scratchpad reports nothing. Test a variant in place, and restore the file from a copy.

**i18n check fails** — see the i18n-changes skill for the four checks and their exact unblocks.

**"no docs page cites this feature" / "a feat PR must change a file under apps/docs/"**: `scripts/check-user-docs.ts`. Each folder in `src/features/` needs a docs page whose `sources` cites the folder or a file in it. If no page describes it, add the folder name and a one-line reason to `scripts/user-docs-coverage-allowlist.json`. Pre-commit and the CI unit test enforce this. On pull requests, `.github/workflows/user-docs.yml` runs the `--pr` mode: a `feat` PR must change a file under `apps/docs/`, or its body needs a line `Docs: none, <reason>`. A body edit runs the check again.

**"no docs page names this control"**: the same script finds the labels of buttons, menu entries and fields by how components use them (`scripts/userDocsLabels.ts`). Name the control on its docs page with `<Ui k="the.key" />`, because Ask AI denies a control that the docs leave out. A control that needs no page goes under `exempt` in `scripts/user-docs-label-allowlist.json`, with a reason. The `backlog` there only shrinks: Quality fails a change that adds to it.

## Recipe: fix a failing bundle budget

1. `pnpm run build && pnpm run size` — size-limit reads `dist/assets/*.js`, so a stale or missing `dist/` gives garbage; CI runs `size:check` right after build.
2. Budgets are in `package.json`: `startupBudget` (startup JS gzip and file count) and the `size-limit` block (total JS, fetched JSON). Open `bundle-analysis.html` at the repo root for a treemap.
3. Split heavy code out of eager chunks with `lazyWithRetry()`; when restructuring module-level singletons, watch for `local/no-init-time-imported-call` (use the `cached ??=` getter pattern).
4. Re-run step 1 until green. Raising a limit is a last resort and belongs in its own reviewed change.

## Pre-PR authoring checklist (defect classes no gate can catch)

`check:doc-drift` is the doc gate. Two failure modes, two fixes:

- _"Docs reference code that does not exist"_ — fix the reference. Only add to
  `allowedMissingRefs` in `scripts/doc-budget.json` when the token genuinely names
  something outside the repo (a library internal, a commit sha, a placeholder); a
  test asserts every allowlist entry is still necessary.
- _"Docs grew past their budget"_ — trim, move the detail into a skill, or run
  `pnpm run check:doc-drift --update` if the growth is warranted.

None of the four gate layers assert these; they recur as user-reported bugs because the suite proves geometry is _valid_, not that it is _manufacturable_ or that _controls move the output_ (see the geometry-debugging and testing recipes). Before opening a PR, if the diff touches:

- **A connector / joint / retention / snap / pad feature** → add a fit test, not just a scenario snapshot: seat-with-clearance + bearing-volume-on-pull-apart (`connectorKeyFit.test.ts`), an insertion-stroke test if it snaps (`snapClipInsertion.test.ts`), undercut pinned above the FDM budget (`constants/connectors.test.ts`), and re-run fit at 0.6/0.8 mm nozzle. "Adds geometry beyond the floor joint" does NOT prove it locks.
- **A geometry-affecting parameter** (tolerance, clearance, offset, size, a mode toggle) → add a differential test: generate at two values, assert the output differs on the axis the param moves AND the two cache keys differ (`baseplateGenerator.scenario.fit-offset.test.ts`). Check that the param appears in the cache key, and that `pieceToBaseplateParams` turns it with the piece if it names a position on the plate.
- **A store/hook branch guarded by optional/undefined state** → cover the empty/undefined/error branch with a settable mock or a real store; a mock that hardcodes the happy value hides the exact branch the bug lives in (#2591/#2599).

## Verification

```bash
pnpm run quality                              # tsc -b --noEmit + oxlint + eslint + knip (the only place knip runs)
pnpm run test:run                             # pre-commit never runs tests; see the testing skill
pnpm run check:boundaries                     # full scan (pre-commit uses --staged)
pnpm run check:component-structure
pnpm run build && pnpm run size               # bundle budgets
```

Run `pnpm run lint`, never raw `eslint`: the script runs oxlint, then ESLint with `NODE_OPTIONS=--max-old-space-size=8192` and its cache. Note `lint-staged` runs `oxlint --fix` per staged file first; anything it cannot autofix aborts the commit before the other gates even run.

## Traps

- Hooks green, CI red on type errors → tsc runs nowhere pre-commit → `pnpm run quality` before every push.
- `knip` findings appear only locally → it is absent from CI → run `pnpm run quality`; delete dead code, or for true false positives adjust `knip.json` (tests and `**/index.ts` are already ignored, export-level findings excluded).
- New Result-returning store API silently unguarded → `RESULT_FUNCTIONS` in `.claude/hooks/result-exhaustion-check.sh` is a hardcoded pipe-list → add the new function name there when you add the API.
- Geometry file edits print a reminder to run the binGenerator scenario tests → `geometry-sanity-check.sh` never blocks, so actually run them — see the geometry-debugging skill.
- For what CI runs versus these local gates, see the release-and-ci skill.
