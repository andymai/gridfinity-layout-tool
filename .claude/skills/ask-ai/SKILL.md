---
name: ask-ai
description: 'Ask AI in the app and on /docs. Paths are src/shell/AskAi/ (the dock), src/features/ask-ai/ (the panel), src/agent/, api/docs-ask.ts, api/_lib/docsAsk/ and scripts/docs-ask-eval/ (the eval). Topics are signed chats, compaction, spend, /check, the layout, baseplate and design previews, and ghost pockets. Load it before you open an Ask AI PR. Symptoms: a preview that differs from Apply, a false all-clear, a chat stuck at 413, a wrong Undo, a proposal that freezes the tab.'
---

# Ask AI

Greptile reviews each PR. The target is a first review with no finding that needs a fix. Before you open a PR, read the diff against the checklist below. Fix what you find. Keep each PR near 1,000 added lines or less (locale JSON and fixtures excluded), because review rounds grow with the diff.

## Before you open a PR

The order is by how often each class drew a "Changes recommended" or critical verdict on the Ask AI PRs.

1. **Model output and photos are untrusted input.**
   - Bound each number that sizes an allocation (a grid, a list, a mask) before any write or regrid. Bound list indices with `pathFits`: a plain decimal index, at most the end of the list.
   - Run the proposal through the target's command schema (`getCommandSchema`), its migration and the generator's own normalizer (`normalizeSplitOverride`). Refuse a value that any of them would refuse or change.
   - Type each value against the current value, or the default when there is none. Nested nulls pass only where the field is nullable. Refuse a path that descends through a scalar.
   - Refuse fields that the editor builds (cell masks, compartment cells, inserts) and protected lists (cutouts, lid cutouts), also when an ancestor object replaces them.
   - Compare settings without key order. Run the checks in try/catch, so a throw refuses the change. Parse a file in one linear pass.
2. **Each `await` is a gap.** After it, make sure that the target did not change: the layout id, the design id, the item kind, and the editor session for an unsaved design. Write in the same tick as that check. New chat, Stop, a newer question, a tool switch and an unmount cancel each continuation that waits (a generation counter or a token). Accept an answer only while its exchange status is `asking`.
3. **Compaction and the size gate always recover.** The kept turns go from 4 down to 0 (`keptTurns`), so a short chat over its signed count still condenses. After a 413, condense once and ask once more at most. A streamed `tooLong` marks the chat full (`reportedSize`). Compaction signs the chain again, so first it ends each request that waits and each envelope that Retry holds (`abandonOpen`). Refuse a summary that `max_tokens` cut. The transcript keeps each turn's `command` as labeled data.
4. **The preview lifecycle holds.**
   - The panel shows and edits live values only: its edit handlers build whole patches and would commit preview values.
   - A hand edit, a drag, Undo, Redo, another layout, a tool switch or a route change ends an open preview. The Apply write does not (`useEndPreviewOnRestore`).
   - After Apply, a design preview stays on top until the live build of the applied design lands. The card's own cleanup clears an open preview only. Leaving Bins and a later edit still end it in any phase.
   - A thumbnail never captures a preview mesh (`waitForPlateCapture`, the canvas preview role).
   - Export, publish, save version, restore and the first name save stay off during a preview. Check again where the action runs, not only at its entry.
   - A preview shows only on the layout and the tool of its card.
   - The layout's ghost bins follow the live layout. End them before the Apply write (`clearPreview` in `useChatBridge`), or the set runs again on the applied layout.
5. **Each model call is charged.** An API refusal before `message_start` charges nothing (`refusedBeforeStart`). A call that ends early charges at least its input plus `maxTokens` of output (`unfinishedCostUsd`). Merge each `message_delta` into the usage (`withDelta`). Reserve before each retry, and end the turn with the resting notice when the cap refuses.
6. **A guarantee needs an independent test.** Test a geometric hold such as never-inward against the analytic shape, not against the gauge that the code uses.
7. **The preview is what Apply writes.** Preview, card and Apply use one write path, with the store's write-time syncs and migrations. Prepare again on the live settings when the preview starts and at Apply (`currentBaseplateChange`). Keep each shown mesh with the params that built it. Apply writes each setting that moves, also a migration side effect.
8. **Shared data stays on this site.** When a chat holds the reader's data, answers link only to this site (`sharedData`, `commandShares`). That flag survives a reload, a compaction and a restart, and `sendable` keeps it out of requests. Consent starts from the saved choice. Always allow syncs across tabs through the `storage` event.
9. **Undo and collab.** One Apply is one undo step. The Applied row's Undo shows only while its step is on top: compare the step (`undoStepOf`), because Undo and Redo rebuild the entries. It hides in collab (`isCollaborative`). A design change resizes its linked bins at Apply, as one layout batch, and not in collab. Its Undo needs both history steps on top. An Apply that changes nothing opens no transaction.
10. **Reads tell the truth.** Name each field's unit (percent of a wall, grid units, mm). Name each cut list. A trimmed copy must still pass its schema (`READER_LIMITS`). Read the frame that the app uses: the open layout's print bed, and an unsynced plate's own grid. Name a designer lock through `controlLocks()`, the rules that the panel calls, never through the constraint engine alone.
11. **Plans and derived data stay current.** Apply computes the linked-bin plan again and refuses when it differs from the card. Decide what was there before with the original facts, then compare the proposed ones. Keep the resize and unlink choices through a replan. After a structural change, carry labels by position, drop the old cells' metadata, derive cutout depths again, and count the variants' bins.
12. **`/check` never gives a false all-clear.** A failed check shows an error and asks nothing. A tool with nothing to check throws `CheckUnavailable`. With no findings the app answers itself (`cleanAnswerKey`), but not while `onScreen` shows a failed build or a warning, which the checks do not cover. Findings are coded data (`checkFinding`), and the server words them (`formatCheckFinding`). Run the checks on live settings, with the app's own predicates. `canPlaceBin` passes problems that a bin has already, so test those as they stand (`checkLayout`). The open layout adds the print bed (`checkOpenLayout`), with the facts of each linked design that the grid reads (`checkLayoutOnScreen`). A subtract, intersect or exclude group is one opening (`placeShapedGroups`).
13. **Signed chats keep their valid prefix.** `checkChain` keeps the turns before the first bad link. A key change drops all turns, and a forged summary drops the whole chat. A new field enters the chained hash only when present, as `command` does. The size gate takes the larger of the signed and the rebuilt count (`signedTokens`).
14. **The card shows all that Apply does.** Show categories, contents, the stash and the layer of each bin. Count each bin one time. Show the linked bins and the variants' bins that a design change resizes or unlinks.
15. **CI gates, not review.** Most visitors never open Ask AI, so its adapters, previews, change code and checks load on first use, out of the startup chunk. Every label goes through en.ts and each non-English locale JSON (see **i18n-changes**).

## When to use

- Work in a path of the description, or on a new reader, change tool, command or preview.
- A review of an Ask AI PR, or a prompt, tool or docs change.

## Mental model

- **One session, two panels.** `src/agent/client/session.ts` runs the app panel (`src/features/ask-ai/utils/askAiChat.ts`) and the docs panel (`apps/docs/.vitepress/theme/askAi/useAskAi.ts`). Test both after a session change.
- **One endpoint, two doors.** `api/docs-ask.ts` serves the docs door and `door: 'app'`, each with its own keys, rate buckets and daily cap. `api/README.md` has the limits and the env. The app door stays off unless `APP_ASSISTANT_ENABLED=true`, or `staff` for the user ids in `APP_ASSISTANT_STAFF` (`access.ts`). Each entry point also needs the `showAskAi` setting: they all read `available` in `askAiStore.ts`. Code outside the feature opens Ask AI through `useAskAiEntry`.
- **One asker's day.** The app door counts each ask (`takeQuestion` in `api/_lib/docsAsk/dayLimits.ts`) as its last gate, so a refusal by another gate uses nothing. A signed-out ask counts on its address, and `addressGroup` makes an IPv6 /64 one address. A signed-in ask counts on its account and on its address, with a ceiling of `ADDRESS_ACCOUNTS` days for the address, so a new account is no new day. Staff accounts have no limit. A turn that records no model call gives its ask back, to the day that took it, unless the reader stopped it. Resume, compact and feedback do not count. Each refusal that lasts the day carries `backAt`, and the panel ends its rest at that time (`useRest`).
- **Two levels at the app door.** Quick (`QUICK_MODEL`) and Standard (`MODEL`) have separate budgets and counts, and `ASK_AI_QUICK_SHARE` turns Quick on. `levelRound` in `api/_lib/docsAsk/levels.ts` runs each round and is the only place that changes the level inside a request. `resumedLevel` changes it after a refused change, but not after an error of the app (`isPrepareFailure`). The browser reports that refusal, so each step up that a client can cause takes one from the asker's day (`takeStepUp`). A round that Standard does again is charged and traced, but it never enters the turn. A question without `level` must behave as before.
- **The server keeps no chat.** Each request carries the signed turns. The server checks the chain, rebuilds the history to the same bytes and runs the tools again. A browser tool ends the request with a signed `pending` envelope, and `resume` continues it. A new question carries that envelope as `passed`, and the server closes its turn first (`closedTurn`), each waiting call `skipped`. The card's change stays on its exchange as `passed`, in this page only. `createReviews` prepares and applies it there with no request, so a skipped change tells the model that it can still apply later.
- **One contract.** `src/agent/contract/` holds the zod schemas and formatters that the browser, the server and the eval share. The readers and preparers in `src/agent/reader/` run in the browser on the app's stores. The design change engine in `src/agent/changes/` holds no data, so a server tool can load it too. `src/agent/server.ts` bundles to `api/_lib/agent` with `build:agent-server`.
- **The shell owns each tool's code.** `src/shell/AskAi/adapters/` holds one `AskAiAdapter` per tool (`src/features/ask-ai/adapter.ts`), because only the shell may import those features. The designer and baseplate adapters load apart (`lazyAdapter.ts`).
- **The prompt prefix is fixed.** `SYSTEM_PROMPT` stays byte-identical, and each door lists one constant tool set (`toolDefinitions`). `stablePrompt` holds the app's fixed rules (`APP_RULES`). What belongs to one question goes in `contextMessage`: a chat keeps a copy for each question.
- **A photo rides with one question.** The app door takes one JPEG with an ask and each resume of its turn (`api/_lib/docsAsk/photo.ts`). The turn and the `pending` envelope sign only its hash and size, and later turns rebuild with a note. `see_photo` sends the newest one again as a picture (`photoRead.ts`), with no card. A typed length rides in the question's text (`photoLength.ts`). The size gate counts an image by its pixels, not by its base64 (`size.ts`).
- **A picture rides with its own turn.** `see_preview` draws the designer's canvas under read consent (`previewShot.ts`), or a named view through `drawViewAtPreset`, which puts the camera back in the same task. Each resume of its turn sends the bytes again (`pictures.ts` in the session), and the server checks them against the hash in the result (`picture.ts`). `see_layout` draws the layout grid from a copy of its DOM with the computed styles inline (`domPicture.ts`). Two at most each question, `see_photo` included.
- **A photo read stays in the tab.** `read_photo_outlines` traces the newest photo that the page holds (`photoTrace.ts`) and answers itself. The GPU step runs only with the standing answer `allowed` (`photoServerTrace.ts`), and `photoGone` stops it when the photo leaves the chat. A scan from Scan a tool waits in `useAskAiStore.scan` with its reviewed trace (`keepScanTrace`). A path pocket names its outline as `trace: '<photo key>.<outline id>'`, which `photoOutlineStore.ts` resolves for the last 4 traced photos.
- **A pocket past the floor is refused.** `placedProblem` (`src/agent/reader/cutoutArrange.ts`) gives the bin size that holds it, so one card grows the bin and adds the pocket. With `pack`, the app makes the pocket changes on the largest floor (`layOut`), finds the smallest bin for what they leave, and packs there (`preparePackOn` in `designPack.ts`). Its own sizes and its `fit.1` go beside the input, so they do not count in the input's limits. Apply refuses when the size changed since the card.
- **A saved chat's id is not always its session id.** A copy of a tab forks to a new id (`chatHistory.ts`).
- **A design Apply waits for its build.** The hook records the Applied row first, then `appliedBuild` waits for the designer's build of what Apply left (`appliedBuild.ts`, at most `APPLIED_BUILD_WAIT_MS`). A chat Apply (`watchBuild`) starts the watch at its write (`markWritten`, `markOpening`). Stop ends the wait through the signal of `resultOf`, and the designer's unmount through `onBuildsUnhosted`.
- **The app opens the tool of a change.** `toolToOpen` (`browserCalls.ts`) names the tool of a layout change, a baseplate change and a new design. The bridge asks the shell to open it (`openTool`), waits for the adapter's `settled()`, and prepares the card there. A change to the open design opens no tool.
- **A layout change links bins to a design.** `set.design` on `updateBin` takes the id of a saved design, and `simulateChangeSet` refuses a design that the device does not hold or that has another size (`linkProblem`). The MCP ops take no design (`plainChangeOpSchema`).
- **Three previews.** Layout: `useChangePreview` shows ghost bins on the grid (`showLayoutPreview`, `showProposedBins`), then one `layout.applyChangeSet`. Baseplate: `setBaseplatePreview` in `baseplatePageStore.ts`, then one layout command. Design: `startDesignPreview`, `applyDesignPreview` and `clearDesignPreview` (`designPreviewApi.ts`) show a second canvas under `useDisplayedDesigner`. The cutout board shows ghost pockets (`showGhostPockets`).

## Recipe: add a change tool

1. Add the schemas and the formatter in `src/agent/contract/`. List the tool for the app door only (`clientTools.ts`, `toolDefinitions`).
2. Write a pure preparer in `src/agent/reader/` that returns a preview, a refusal with its path, or invalid. Copy `prepareBaseplateChanges`.
3. Give the tool's adapter `preview` and `clearPreview`. Apply prepares again on the live state, then writes one undo step.
4. Put the card's labels in en.ts and each non-English locale JSON. Reuse the tool's own keys for setting labels.
5. Register the tool in the hostile-input suite: a subject and `describeHostileProposals(subject)` in `src/shell/AskAi/adapters/hostileProposals.test.ts`, and its name in `prepareCalls` (`browserCalls.ts`). Every case must pass.

## Recipe: add a command

1. Add its schema to `askCommand` in `src/agent/contract/commands.ts`, and its entry to `src/features/ask-ai/commands/commands.ts`.
2. Word its guidance on the server in `api/_lib/docsAsk/prompt.ts`. Name it in `commandLine` (`api/_lib/docsAsk/summary.ts`), so a condensed chat keeps it.
3. Carry `command` through the turn, the `pending` envelope, the restore, Retry and the eval's stored turns.

## Verification

```bash
pnpm run typecheck
pnpm run test:run src/agent src/features/ask-ai src/shell/AskAi api/_lib/docsAsk api/docs-ask apps/docs/.vitepress/theme/askAi
```

Don't run the paid eval. Andy reviews PostHog LLM traces (`api/_lib/docsAsk/traces.ts`). Cover a prompt change with deterministic tests: the prompt assembly, the tool lists for each door, and the refusal paths.

For bundle size, build main and the branch in two fresh worktrees and compare the startup output of `pnpm run size`. A local build in the main checkout reads high.

## Traps

| Symptom                                               | Cause                                                                              | Fix                                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| The grid clips the drawer when the dock opens         | The dock had no width while its chunk loaded                                       | Give the dock its width as soon as it opens                                                                                           |
| A model answer drops after a prompt edit              | A fixed app rule is in neither `stablePrompt` nor `contextMessage`                 | Test the prompt assembly for each door (`promptText` in `prompt.test.ts`)                                                             |
| Retry or a reload loses a command's guidance          | `command` did not go through restore or resume                                     | Carry it through each path of the command recipe                                                                                      |
| A hand edit during a preview applies the proposal     | An edit handler built its patch from preview values                                | Show and edit live values only                                                                                                        |
| A library thumbnail shows a proposal                  | The capture ran on a preview mesh                                                  | Capture only a live mesh (`waitForPlateCapture`)                                                                                      |
| A chat stays at 413                                   | Compaction kept each turn of a short, heavy chat                                   | Keep fewer turns when the signed count is over half the budget (`keptTurns`)                                                          |
| Escape in the composer closes the tablet overlay      | The overlay listens in the capture phase                                           | Skip keys from a field with `aria-activedescendant`, a menu or a list box                                                             |
| The startup chunk grows                               | An eager import of adapter, preview or change code                                 | Import it on first use; measure the delta against a main build                                                                        |
| A ghost pocket hides under a pocket or covers handles | A nested three.js group sorts at render order 0                                    | Give each nested group its band from `RENDER_ORDER`                                                                                   |
| A discarded preview build blocks the next one         | The old request still holds the bridge lease                                       | Send through `sendOwned`, which frees the lease on abort and cancels only its own id                                                  |
| A read tells the model about pockets the print lacks  | The reader rebuilt the worker's rules by hand                                      | Call the worker's own plan (`planCutoutCuts`, `unitCopies`); move kernel-free worker code to `src/shared/utils` first                 |
| A commit adds a `max-lines` warning                   | `api/docs-ask.ts` and `session.ts` sit near 500                                    | Move a pure helper out first (`origin.ts`, `exchange.ts`)                                                                             |
| A lazy import grows `main-*.js` by a few bytes        | It reaches a module in main, which gains an export                                 | Count main's exports against a main build                                                                                             |
| The model sends a refused change again                | The refusal's advice cannot work, such as a later call that the write undoes again | A refusal's advice must be followable: name a later call only when a probe of it passes, and test that the advice succeeds            |
| The card thanks for a note that did not arrive        | The detail of a thumbs down is a second request, and the card did not wait for it  | `sendFeedback` resolves true only for a request that the server took; keep the note on false                                          |
| A proposal freezes the tab                            | A search on the main thread with no bound on its work                              | Bound it by a work count for its cost (`GaugeWork`)                                                                                   |
| A model's `style: solid` cuts no pockets              | The style picker runs the constraint engine, and a raw write skips it              | Write the setting through the control's own function (`paramsWithStyle`)                                                              |
| Apply writes while the preview still shows            | A lazy adapter cleared in a `.then()`, one microtask late                          | Run a loaded module's call at once (`lazyCalls`); test an order claim with the real adapter                                           |
| A turn ends with a blank answer                       | The last round runs with no tools, and it can end on thinking alone                | `LAST_ROUND_NOTE` follows the results that it reads, in the live loop and in `answerMessages`. A turn with no text sends `unfinished` |
| An order test passes without the fix                  | The stub resolves in the same microtask chain as the code under test               | Let a macrotask pass (`setTimeout` 0) before the stub resolves, then break the fix and see the test fail                              |
