# E2E Testing

Playwright browser tests covering all major features across 6 browser/device configurations.

```mermaid
graph TB
    FIX[fixtures.ts<br/>50+ helpers] --> SPECS["Spec Files"]
    UTIL[test-utils.ts<br/>storage, bin selection] --> FIX
    CFG[playwright.config.ts<br/>6 browsers, parallel] --> SPECS
    SPECS --> DT[Desktop<br/>Chromium, Firefox, WebKit]
    SPECS --> MB[Mobile<br/>Pixel 5, iPhone 12]
    SPECS --> TB[Tablet<br/>iPad gen 7]
```

## Key Files

| File                   | Purpose                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `fixtures.ts`          | Custom wait helpers, grid interaction, UI panel selectors, viewport constants         |
| `test-utils.ts`        | Storage isolation (`clearAllStorage`), auto-save polling, deterministic bin selection |
| `playwright.config.ts` | 6 browser projects, parallel execution, 0 retries                                     |

## What CI Runs

CI runs the specs in this table, in Chromium, and the kernel spec in WebKit. A spec that is not in the table runs only by hand, and so do the other browsers in the matrix below.

| Check                                        | Specs                                                        | App                          |
| -------------------------------------------- | ------------------------------------------------------------ | ---------------------------- |
| Core browser tests (`ci.yml`, not required)  | The planner's core specs. The `browser-core` job lists them. | The build of the `build` job |
| Panel layout (`ci.yml`, required)            | `bin-designer/panel-layout.spec.ts`                          | Its own build                |
| `kernel-webkit.yml` (not required)           | `bin-designer/exact-kernel.spec.ts`, for a new kernel only   | Its own build                |
| `smoke-preview.yml`, `smoke-postpromote.yml` | `smoke/`                                                     | The deployed site            |

With `CI` set, Playwright serves the built app, and without it the dev server. The built app has no `/src/` modules, so a test in a core spec that uses `seedBins`, `readBins` or `readStoredLayout` starts with `test.skip(BUILT_APP, reason)` and runs only by hand. To run a spec as CI does:

```bash
pnpm run build
CI=1 pnpm run test:e2e e2e/staging.spec.ts --project=chromium
```

## Browser Matrix

| Project       | Device          | Viewport |
| ------------- | --------------- | -------- |
| chromium      | Desktop Chrome  | 1280×720 |
| firefox       | Desktop Firefox | 1280×720 |
| webkit        | Desktop Safari  | 1280×720 |
| mobile-chrome | Pixel 5         | 393×851  |
| mobile-safari | iPhone 12       | 390×844  |
| tablet        | iPad (gen 7)    | 810×1080 |

## Test Scaffold

```typescript
test.describe('Feature', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await clearAllStorage(page);
    await page.goto('/'); // not reload(): see gotcha 9
    await waitForAppReady(page);
  });

  test.afterEach(async ({ page }) => {
    await clearAllStorage(page);
    await resetViewport(page); // CRITICAL: prevents mobile pollution
  });
});
```

## Core Selectors

| Element      | Selector                | Helper                     |
| ------------ | ----------------------- | -------------------------- |
| Grid         | `[role="application"]`  | `getGrid()`                |
| Bins         | `[data-bin-id]`         | `waitForBinCount()`        |
| Staging bins | `[data-staging-bin-id]` | `waitForStagingBinCount()` |
| Inspector    | `[data-inspector]`      | `getInspector()`           |
| Sidebar      | `[data-sidebar]`        | `getSidebar()`             |
| Dialogs      | `[role="dialog"]`       | `getActiveDialog()`        |
| Mobile nav   | `[data-bottom-nav]`     | `getBottomNav()`           |

## Grid Coordinates

```typescript
const bounds = await getGridBounds(page);
const screenX = bounds.x + gridX;
const screenY = bounds.y + gridY;
// Grid (0,0) = bottom-left, but mouse uses screen coords (top-left)

// Draw a bin via helper
const bin = await drawBinOnGrid(page, 50, 50, 100, 100);
```

## Gotchas

1. **Viewport pollution** — mobile tests set 375×667; must call `resetViewport()` in `afterEach` or cascading failures occur
2. **Bin DOM order non-deterministic** — use `getBinByIndex(page, i)` instead of `.first()` / `.last()` for parallel safety
3. **Exact cells**: a drawn bin's cells depend on the zoom. `seedBins` places bins at exact cells (dev server only), and `readBins` reads them back
4. **Paint mode must exit** — call `waitForPaintModeExited()` before next grid interaction
5. **Auto-save polling** — before a reload, use `waitForNothingUnsaved()` or `waitForSavedLayout()`, not a fixed wait: a save can take 3 seconds. `waitForAutoSave()` only sees that a record exists
6. **3D canvas slow** — takes ~10s to load; use `waitForCanvas(page, 10000)` timeout
7. **0 retries policy** — flakes are root-caused, not masked; `retries: 0` in config
8. **Mouse steps matter** — use `{ steps: 5 }` for drag operations; too few = unreliable movement
9. **Clear, then `goto('/')`** — the address holds the id of the open layout. After a clear, `reload()` asks the server for that id as a shared layout, and its loading overlay can take the first click
