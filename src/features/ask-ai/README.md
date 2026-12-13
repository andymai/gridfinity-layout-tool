# Ask AI in the app

The Ask AI panel in Layout, Bins and Baseplate. It runs the same session as the docs panel (`src/agent/client/session.ts`) against `/api/docs-ask` with `door: 'app'`, which the server keeps behind `APP_ASSISTANT_ENABLED` (see `api/README.md`). The panel shows only with the `showAskAi` setting on too (`follow` in `store/askAiStore.ts`).

## Key files

- `utils/askAiChat.ts`: the one session for the page. Each change publishes a new snapshot for `useSyncExternalStore`, because React Compiler skips a child whose props keep their identity.
- `utils/browserCalls.ts`: runs the browser calls. `propose_changes` runs `prepareChanges` on the open layout, and Apply runs the set again before `layout.applyChangeSet`, so one Undo reverts it. A read without an id gives the preview on screen (`SHARED_PREVIEW_ID`) with `preview: true`. `prepareChanges` refuses a shared layout, but changes an open, unsaved plan in place (`plan: true`), and Save keeps the plan with those changes.
- `utils/changePreview.ts` and `utils/changeGroups.ts`: the change card's map and its summary by kind.
- `store/askAiDecisions.ts`: what became of each change card, for the row that stays.
- `adapter.ts`: what each tool gives the panel (its place, its open design), from one adapter per tool in `src/shell/AskAi/adapters`.

## Gotchas

- `src/shell/AskAi/AskAiShell` renders the panel once into one element; each tool's `askAiDock` slot moves it in (`DockSlot.tsx`), so a tool switch keeps its state.
- The answer HTML comes from `render.ts`, which escapes the model's HTML. Keep every new element in it a real button or link: one click listener on the container handles them.
