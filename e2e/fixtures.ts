import type { Page, Locator } from '@playwright/test';
import { expect, test as base } from '@playwright/test';

/**
 * The bin designer opens one section of its settings at a time. A spec sets
 * controls in any of them, so it starts with all of them open, unless it picks a
 * view itself. The card that asks a new person for the drawer size covers the
 * middle of the empty grid, where specs draw, so it counts as answered.
 */
const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(() => {
      const defaults = {
        'gridfinity-designer-view-mode-v1': 'scroll',
        'gridfinity-planner-size-prompt-done': 'true',
      };
      try {
        for (const [key, value] of Object.entries(defaults)) {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        }
      } catch {
        return;
      }
    });
    await provide(page);
  },
});

export { test, expect };

/** CI runs the built app and a local run the dev server: `webServer` in the Playwright config. */
export const BUILT_APP = Boolean(process.env.CI);

// Re-export test utilities for convenience
export {
  clearAllStorage,
  waitForAutoSave,
  waitForSavedLayout,
  waitForNothingUnsaved,
  resetViewport,
  getNewestBin,
  getBinByIndex,
  getBinCount,
} from './test-utils';

// Default timeout for wait operations (ms)
const DEFAULT_TIMEOUT = 5000;

/**
 * Helper to get the grid canvas element.
 * The grid has role="application" and contains the drawer grid.
 */
export async function getGrid(page: Page): Promise<Locator> {
  return page.locator('[role="application"]');
}

/**
 * Open the bin designer's design list. Phones and tablets have no list button
 * in the header; tapping the design name opens the same list there.
 */
export async function openDesignList(page: Page) {
  await page.getByTitle('Open design list').first().click();
}

export async function openLayoutManager(page: Page) {
  await page.getByRole('button', { name: /Switch layout/ }).click();
  await page.getByRole('menuitem', { name: 'Manage layouts' }).click();
}

export async function renameActiveLayout(page: Page, name: string) {
  await page.getByRole('button', { name: /^Click to edit layout name/ }).click();
  const input = page.locator('header input[type="text"]');
  await input.fill(name);
  await input.press('Enter');
}

export interface SeedBin {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly label: string;
}

export interface PlacedBin {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

interface SeedApp {
  commandBus: {
    dispatch: (command: unknown) => { ok: boolean; value?: { value: unknown }; error?: unknown };
  };
  createCommand: (type: string, payload: Record<string, unknown>) => unknown;
  useLayoutStore: {
    getState: () => {
      layout: {
        layers: Array<{ id: string }>;
        categories: Array<{ id: string }>;
        bins: Array<PlacedBin & { id: string; label: string }>;
      };
    };
  };
}

/**
 * Place bins on the bottom layer at exact cells through the app's own
 * commands, where drawing them would depend on pixel coordinates. It imports
 * the app's modules by their `/src/` path, which only the Vite dev server
 * serves, so a test that CI runs skips on {@link BUILT_APP}. Returns the new bin
 * ids in the order given.
 */
export async function seedBins(page: Page, bins: readonly SeedBin[]): Promise<string[]> {
  return page.evaluate(async (specs) => {
    const loaded: unknown[] = await Promise.all(
      ['/src/core/cqrs/index.ts', '/src/core/store/layout/index.ts'].map((path) => import(path))
    );
    const app = Object.assign({}, ...loaded) as SeedApp;
    const { layout } = app.useLayoutStore.getState();
    return specs.map((spec) => {
      const added = app.commandBus.dispatch(
        app.createCommand('bin.add', {
          ...spec,
          layerId: layout.layers[0].id,
          height: 3,
          category: layout.categories[0].id,
          notes: '',
        })
      );
      if (!added.ok || typeof added.value?.value !== 'string') {
        throw new Error(`Bin ${spec.label} was not placed: ${JSON.stringify(added.error)}`);
      }
      return added.value.value;
    });
  }, bins);
}

/**
 * The open layout as the app last saved it, read through its own storage on
 * the dev server: the stored record is compressed.
 */
export async function readStoredLayout(page: Page): Promise<Record<string, unknown> | null> {
  return page.evaluate(async () => {
    const storagePath = '/src/core/storage/index.ts';
    const storage = (await import(storagePath)) as {
      loadLibraryAsync: () => Promise<{ activeLayoutId: string } | null>;
      loadLayoutAsync: (id: string) => Promise<Record<string, unknown> | null>;
    };
    const library = await storage.loadLibraryAsync();
    return library ? storage.loadLayoutAsync(library.activeLayoutId) : null;
  });
}

export async function readBins(page: Page, ids: readonly string[]): Promise<PlacedBin[]> {
  return page.evaluate(async (wanted) => {
    const storePath = '/src/core/store/layout/index.ts';
    const { useLayoutStore } = (await import(storePath)) as Pick<SeedApp, 'useLayoutStore'>;
    const bins = useLayoutStore.getState().layout.bins;
    return wanted.map((id) => {
      const bin = bins.find((b) => b.id === id);
      if (!bin) throw new Error(`No bin ${id}`);
      return { x: bin.x, y: bin.y, width: bin.width, depth: bin.depth };
    });
  }, ids);
}

/**
 * Helper to wait for the app to be fully loaded.
 */
export async function waitForAppReady(page: Page) {
  await page.waitForSelector('header', { timeout: 10000 });
  // Wait for grid to be rendered
  await page.waitForSelector('[role="application"]', { timeout: 10000 });
}

/**
 * Helper to get the grid bounds for mouse interactions.
 */
export async function getGridBounds(page: Page) {
  const grid = page.locator('[role="application"]');
  await grid.waitFor({ state: 'visible' });
  const bounds = await grid.boundingBox();
  if (!bounds) throw new Error('Grid not found');
  return bounds;
}

// ============================================================================
// ROBUST WAIT HELPERS - Use these instead of waitForTimeout
// ============================================================================

/**
 * Wait for a specific number of bins on the grid.
 */
export async function waitForBinCount(page: Page, count: number, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('[data-bin-id]')).toHaveCount(count, { timeout });
}

/**
 * Wait for a bin to be selected (aria-pressed="true").
 */
export async function waitForBinSelected(bin: Locator, timeout = DEFAULT_TIMEOUT) {
  await expect(bin).toHaveAttribute('aria-pressed', 'true', { timeout });
}

/**
 * Wait for no bins to be selected.
 */
export async function waitForNoSelection(page: Page, timeout = DEFAULT_TIMEOUT) {
  // Wait until no bin has aria-pressed="true"
  await expect(page.locator('[data-bin-id][aria-pressed="true"]')).toHaveCount(0, { timeout });
}

/**
 * Wait for a specific number of bins to be selected.
 */
export async function waitForSelectionCount(page: Page, count: number, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('[data-bin-id][aria-pressed="true"]')).toHaveCount(count, { timeout });
}

/**
 * Wait for undo button to be enabled.
 */
export async function waitForUndoEnabled(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByRole('button', { name: /undo/i })).toBeEnabled({ timeout });
}

/**
 * Wait for undo button to be disabled.
 */
export async function waitForUndoDisabled(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByRole('button', { name: /undo/i })).toBeDisabled({ timeout });
}

/**
 * Wait for redo button to be enabled.
 */
export async function waitForRedoEnabled(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByRole('button', { name: /redo/i })).toBeEnabled({ timeout });
}

/**
 * Wait for redo button to be disabled.
 */
export async function waitForRedoDisabled(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByRole('button', { name: /redo/i })).toBeDisabled({ timeout });
}

/**
 * Wait for a toast message to appear.
 */
export async function waitForToast(page: Page, pattern: RegExp, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByText(pattern)).toBeVisible({ timeout });
}

/**
 * Wait for a dialog to be visible.
 */
export async function waitForDialog(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(getActiveDialog(page)).toBeVisible({ timeout });
}

/**
 * Get the active dialog.
 */
export function getActiveDialog(page: Page): Locator {
  return page.locator('[role="dialog"]');
}

/**
 * Helper to close any lingering dialogs in afterEach cleanup.
 */
export async function closeDialogs(page: Page): Promise<void> {
  const dialogs = getActiveDialog(page);
  if ((await dialogs.count()) > 0) {
    await page.keyboard.press('Escape');
    await dialogs.waitFor({ state: 'detached', timeout: 1000 }).catch(() => {});
  }
}

/**
 * Wait for dialog to close.
 */
export async function waitForDialogClosed(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(getActiveDialog(page)).not.toBeVisible({ timeout });
}

/**
 * Wait for stash container to be visible (has bins).
 */
export async function waitForStashVisible(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('[data-staging-bin-id]').first()).toBeVisible({ timeout });
}

/**
 * Wait for stash to be empty/hidden.
 */
export async function waitForStashHidden(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('[data-staging-bin-id]')).toHaveCount(0, { timeout });
}

/**
 * Wait for staging bins count.
 */
export async function waitForStagingBinCount(page: Page, count: number, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('[data-staging-bin-id]')).toHaveCount(count, { timeout });
}

/**
 * Wait for paint mode indicator to be visible.
 */
export async function waitForPaintMode(
  page: Page,
  width: number,
  depth: number,
  timeout = DEFAULT_TIMEOUT
) {
  await expect(page.getByText(new RegExp(`paint.*${width}×${depth}`, 'i'))).toBeVisible({
    timeout,
  });
}

/**
 * Wait for paint mode to be exited.
 * Looks for the paint mode button (with aria-label="Exit paint mode") to not be visible.
 */
export async function waitForPaintModeExited(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.getByRole('button', { name: 'Exit paint mode' })).not.toBeVisible({ timeout });
}

/**
 * Wait for canvas (3D preview) to be visible.
 */
export async function waitForCanvas(page: Page, timeout = 10000) {
  await expect(page.locator('canvas').first()).toBeVisible({ timeout });
}

/**
 * Wait for canvas (3D preview) to be hidden.
 */
export async function waitForCanvasHidden(page: Page, timeout = DEFAULT_TIMEOUT) {
  await expect(page.locator('canvas')).not.toBeVisible({ timeout });
}

// ============================================================================
// IMPROVED INTERACTION HELPERS
// ============================================================================

/**
 * Helper to draw a bin on the grid by dragging.
 * Returns the bin locator for the newly created bin.
 */
export async function drawBinOnGrid(
  page: Page,
  startX: number,
  startY: number,
  endX: number,
  endY: number
): Promise<Locator> {
  const countBefore = await page.locator('[data-bin-id]').count();
  const bounds = await getGridBounds(page);

  await page.mouse.move(bounds.x + startX, bounds.y + startY);
  await page.mouse.down();
  await page.mouse.move(bounds.x + endX, bounds.y + endY, { steps: 5 });
  await page.mouse.up();

  // Wait for bin count to increase
  await waitForBinCount(page, countBefore + 1);

  // Return the newest bin (more explicit than .last())
  const { getNewestBin } = await import('./test-utils');
  return getNewestBin(page);
}

/**
 * Helper to select a bin at a position and verify selection.
 */
export async function selectBinAt(page: Page, x: number, y: number) {
  const bounds = await getGridBounds(page);
  await page.mouse.click(bounds.x + x, bounds.y + y);

  // Wait for at least one bin to be selected
  await expect(page.locator('[data-bin-id][aria-pressed="true"]').first()).toBeVisible({
    timeout: DEFAULT_TIMEOUT,
  });
}

/**
 * Helper to count bins displayed on the grid.
 */
export async function countBins(page: Page): Promise<number> {
  const bins = page.locator('[data-bin-id]');
  return bins.count();
}

/**
 * Helper to select a bin size from the palette.
 */
export async function selectBinSize(page: Page, width: number, depth: number) {
  const paletteTrigger = page.getByRole('button', { name: /Size Brush/i });
  await paletteTrigger.click();

  const sizeButton = page
    .getByRole('button', { name: new RegExp(`select paint size: ${width}×${depth}`, 'i') })
    .first();
  await sizeButton.click();

  // Wait for the paint mode indicator to confirm the selection took effect
  await page
    .getByText(new RegExp(`paint.*${width}×${depth}`, 'i'))
    .waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
}

/**
 * Helper to fill the current layer with bins of selected size.
 */
export async function fillLayerWithSize(page: Page, width: number, depth: number) {
  await selectBinSize(page, width, depth);

  // Fill button is in the sidebar
  const sidebar = getSidebar(page);
  const fillButton = sidebar.getByRole('button', {
    name: new RegExp(`fill with ${width}×${depth}`, 'i'),
  });
  await fillButton.click();

  // Wait for toast notification confirming bins were added
  await page.getByText(/added \d+ bins/i).waitFor({ state: 'visible', timeout: 5000 });
}

/**
 * Get the right panel (inspector).
 * Uses data-inspector attribute for robust selection.
 */
export function getInspector(page: Page): Locator {
  return page.locator('[data-inspector]');
}

/**
 * Get the left sidebar.
 * Uses data-sidebar attribute for robust selection.
 */
export function getSidebar(page: Page): Locator {
  return page.locator('[data-sidebar]');
}

/**
 * Get the stash container.
 * Uses data-stash attribute for robust selection.
 */
export function getStash(page: Page): Locator {
  return page.locator('[data-stash]');
}

/**
 * Get the grid toolbar.
 * Uses data-grid-toolbar attribute for robust selection.
 */
export function getGridToolbar(page: Page): Locator {
  return page.locator('[data-grid-toolbar]');
}

/**
 * Get the 3D preview container.
 * Uses data-3d-preview attribute for robust selection.
 */
/**
 * The planner toolbar's 3D view toggle. A wide toolbar shows and names it
 * "3D View"; a narrow one shows an icon named for what a click does.
 */
export function get3DToggle(page: Page): Locator {
  return page.getByRole('button', { name: /^(3D View|Show 3D preview|Hide 3D preview)$/ }).first();
}

export function get3DPreview(page: Page): Locator {
  return page.locator('[data-3d-preview]');
}

/**
 * Get the expanded 3D preview.
 * Uses data-3d-expanded attribute for robust selection.
 */
export function get3DExpanded(page: Page): Locator {
  return page.locator('[data-3d-expanded]');
}

/**
 * Get the print list section.
 * Uses data-print-list attribute for robust selection.
 */
export function getPrintList(page: Page): Locator {
  return page.locator('[data-print-list]');
}

// Mobile viewport configurations
export const MOBILE_VIEWPORT = { width: 375, height: 667 };
export const TABLET_VIEWPORT = { width: 768, height: 1024 };

/**
 * Wait for mobile layout to be ready (bottom nav visible).
 */
export async function waitForMobileAppReady(page: Page) {
  // Wait for the bottom nav bar that's unique to mobile
  await page.waitForSelector('[data-bottom-nav]', { timeout: 10000 });
  // Wait for grid to be rendered
  await page.waitForSelector('[role="application"]', { timeout: 10000 });
}

/**
 * Get the mobile bottom navigation bar.
 * Uses data-bottom-nav attribute for robust selection.
 */
export function getBottomNav(page: Page): Locator {
  return page.locator('[data-bottom-nav]');
}

/**
 * Get the mobile bottom sheet (when a panel is open).
 */
export function getBottomSheet(page: Page): Locator {
  return page
    .locator('[role="dialog"]')
    .filter({ hasText: /(Layers|Categories|Inspector|Settings|Print)/ });
}
