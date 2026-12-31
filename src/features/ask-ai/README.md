# Ask AI in the app

The Ask AI panel in Layout, Bins and Baseplate. It runs the same session as the docs panel (`src/agent/client/session.ts`) against `/api/docs-ask` with `door: 'app'`, which the server keeps behind `APP_ASSISTANT_ENABLED` (see `api/README.md`). The panel shows only with the `showAskAi` setting on too (`follow` in `store/askAiStore.ts`).

## Key files

- `utils/askAiChat.ts`: the one session for the page. Each change publishes a new snapshot for `useSyncExternalStore`, because React Compiler skips a child whose props keep their identity. With the reads allowed, the first question of a chat takes the read of `openReadFor` with it (`src/agent/client/firstRead.ts`), except a command, a photo question, and a read that fails or needs more than 500 ms.
- `utils/browserCalls.ts`: runs the browser calls. `propose_changes` runs `prepareChanges` on the open layout, and Apply runs the set again before `layout.applyChangeSet`, so one Undo reverts it. A read without an id gives the preview on screen (`SHARED_PREVIEW_ID`) with `preview: true`. A layout read with `mergeBins` runs the merge window's plan (`registerMergeCheck`). `prepareChanges` refuses a shared layout, but changes an open, unsaved plan in place (`plan: true`), and Save keeps the plan with those changes. A call that throws reports `ask_ai_prepare_change` (`changeErrors.ts`) and answers for itself: a read is unavailable, and a change goes back refused (`prepareFailure`), with a card for a design change in Bins (`prepareFailed`).
- `utils/changeErrors.ts`: reports a call's error with its tool, unless a write gives no `cause` or storage reported it (`isReportedStorageError`).
- `utils/changePreview.ts` and `utils/changeGroups.ts`: the change card's map and its summary by kind.
- `utils/cardKinds.ts`: one row for each kind of change card: the tool that applies it, where its preview shows (`null`: nowhere, as for new designs), and the label when the reader does not take it.
- `utils/requestCard.ts`: what a waiting card offers (`cardParts`) and the answer of a press on it (`changesAnswer`), for the card and the 3D view's bar.
- `components/AskAiChangePreview`: shows the waiting change and offers the card's answers to the bar (`offerPreviewAnswer` in `src/shared/askAi/previewAnswer.ts`). With the panel closed, 3D views keep the change; the grid and the appearance only on a phone. The shell mounts it after the panel loads.
- `store/readsAnswers.ts`: the answer to the reads of a card that also proposes a change, for the card and the bar.
- `hooks/useChangeUndo.ts`: when an applied change still has an Undo, for the Applied row and the message after an Apply with the panel closed (`hooks/useApplyMessage.ts`, `store/applyReport.ts`).
- `utils/applyCall.ts`: applies a card's change and leaves its row. A baseplate change leaves it before the facts of the plate load (`onApplied`). A row with no undo step has no layout Undo (`recordApplied`). A refusal at Apply leaves a declined row (`declinedDecision`), but not after Stop or a partial change. `forgetDeclined` removes it when the card comes back.
- `store/askAiDecisions.ts`: what became of each change card, for the row that stays. `undone` marks an applied change taken back. The row's own Undo sets it, and `utils/followUndo.ts` follows the histories, also with the row off screen. A history that lost the step changes nothing.
- `hooks/useStarters.ts`: the rows of a new chat. Empty rows hold their places until the tool's first checks end, 1 second at most. What they find later changes nothing. An edit, or a tool that loads after that second, checks again.
- `components/AskAiReadConsent`: asks for the read permission before an example goes out (`needsRead` in `utils/starters.ts`). The example waits in `heldStarter` of `store/askAiStore.ts`, so the card comes back when a closed panel opens again. A write to the draft, another chat and another tool end it.
- `utils/effort.ts`: the level (Quick, Medium or Deep; Medium is `standard` in the code) and the price of the next question: 0 for the account's free one on Deep (`credits.trial`). A chat keeps its level in sessionStorage, and a picked free one stays on the device (`store/askAiPrefs.ts`). `hooks/useEffort.ts` gives it to the menu, `components/AskAiEffortPicker`. All of it shows only when the status request reports `quick`. A Supporter's question asks for Deep (`levelToAsk`); an answer that went lower for lack of allowance says so (`loweredText`).
- `hooks/useAllowance.ts`: the levels that a Supporter's allowance pays for. They have no price and no count, and `useRest` does not rest the panel. `src/shared/supporter` keeps the time and what is left.
- `hooks/useSupport.ts`: the Supporter sheet, from the rest notice, the line above the field, the Effort menu and a refused question. It opens by itself for a question that the free ones or Deep refused, and asks it again after the payment.
- `components/AskAiEffortLine`: the line above the question field (`utils/effortText.ts`): the price, the last 3 free questions, and what is used up until when (`src/shared/utils/restTime.ts`). `hooks/useAnnounced.ts` reads its changes out.
- `utils/limitEvents.ts`: the events `ask_ai_limit` and `ask_ai_after_limit`, once a day in a tab, with no chat id.
- `store/askAiVisit.ts`: the event `ask_ai_closed_unasked`, once in a tab, when the opening that sent `ask_ai_opened` stays on desktop and ends with no question: the panel closes, or the page goes away or shows no tool.
- `utils/buyCredits.ts`: the way to the sign-in page and the payment page. `store/creditsReturn.ts` keeps what the reader left for, and `hooks/useCreditsReturn.ts` goes on from there. `components/AskAiCreditsOffer` shows in the Effort menu and in the rest notice, while the status request reports `credits.onSale` and `quick`. A thumbs down on a `paid` answer gives credits back, also with analytics off.
- `utils/changeOutcomes.ts`: the event `ask_ai_change`. `started` is how the chat got its first level, and `level` proposed the change.
- `adapter.ts`: what each tool gives the panel (its place, its open design), from one adapter per tool in `src/shell/AskAi/adapters`.

## Gotchas

- The panel claims every drag of files (`src/shared/hooks/usePhotoDrop.ts`) and takes a photo only while the question field shows. An `<img>` in the panel needs `draggable={false}`, or a drag of it drops as a new photo.
- `utils/photoServerTrace.ts`: where the site has the AI trace (never a self-hosted build) and with the reader's standing yes, a photo read sends the question's photo to `/api/photo-trace` with the ticket of its waiting turn (`BrowserCall.ticket`). No ticket: the device's trace. The result says `by: 'model'`.
- `src/shell/AskAi/AskAiShell` renders the panel once into one element; each tool's `askAiDock` slot moves it in (`DockSlot.tsx`), so a tool switch keeps its state.
- The dock shows `components/AskAiLoading` until the panel's code loads. The shell fades the dock in, so neither part fades. Pointer or focus on the Ask AI button loads the code early, once the server answers (`src/shell/AskAi/askAiPanelLoader.ts`).
- With Quick on, `resting` in the store tells of Medium only. Read `useRest` instead.
- Never count the free questions in the browser: a network can share them. The status and the start of each answer name what is left (`noteLeft`), until its `until` (`src/shared/hooks/usePassed.ts`).
- "Use Quick for free" lasts until `quickFreeUntil` (`store/askAiPrefs.ts`) and leaves the picked level alone, so Medium comes back.
- The server charges only what the request agrees to (`credits`). `utils/effort.ts` sends the price that the panel showed (`showPriced`), never one computed at the send.
- The answer HTML comes from `render.ts`, which escapes the model's HTML. Keep each new element a real button or link: one click listener on the container handles them.
