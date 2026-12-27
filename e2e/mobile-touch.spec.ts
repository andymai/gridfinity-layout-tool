import {
  test,
  expect,
  BUILT_APP,
  MOBILE_VIEWPORT,
  getInspector,
  seedBins,
  waitForAppReady,
  waitForMobileAppReady,
  getGridBounds,
  drawBinOnGrid,
  waitForBinCount,
  waitForBinSelected,
  waitForNoSelection,
  clearAllStorage,
  resetViewport,
  getActiveDialog,
} from './fixtures';

/**
 * Mobile touch interaction tests.
 *
 * These tests verify that core grid interactions (draw, drag, resize) work
 * reliably on touch devices. They run on mobile-chrome (Pixel 5) and
 * mobile-safari (iPhone 12) projects which have hasTouch: true.
 *
 * Key fixes being validated:
 * - useLayoutEffect for document-level event listeners (prevents race condition)
 * - touchAction: 'none' on GridCanvas (prevents pointercancel during draw)
 * - Resize handle guard in Bin.handlePointerDown (defense-in-depth)
 */
test.describe('Mobile Touch Interactions', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto('/');
    await clearAllStorage(page);
    await page.reload();
    await waitForMobileAppReady(page);
  });

  test.afterEach(async ({ page }) => {
    await clearAllStorage(page);
    await resetViewport(page);

    const dialogs = getActiveDialog(page);
    if ((await dialogs.count()) > 0) {
      await page.keyboard.press('Escape');
      await dialogs.waitFor({ state: 'detached', timeout: 1000 }).catch(() => {});
    }
  });

  test('quick draw gesture completes without pointercancel', async ({ page }) => {
    // A fast draw gesture should create a bin, not be cancelled by the browser.
    // Before the touchAction fix, the browser would fire pointercancel because
    // touchAction was 'pan-x pan-y' at pointerdown time.
    const bounds = await getGridBounds(page);

    const startX = bounds.x + 30;
    const startY = bounds.y + 30;
    const endX = bounds.x + 100;
    const endY = bounds.y + 100;

    // Simulate a quick touch-drag (fewer steps = faster gesture)
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 3 });
    await page.mouse.up();

    // Bin should be created despite the fast gesture
    await waitForBinCount(page, 1);
  });

  test('tap on bin selects it', async ({ page }) => {
    // Create a bin first
    const bounds = await getGridBounds(page);
    await page.mouse.move(bounds.x + 30, bounds.y + 30);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 100, bounds.y + 100, { steps: 5 });
    await page.mouse.up();
    await waitForBinCount(page, 1);

    // Deselect by tapping empty area
    await page.mouse.click(bounds.x + 200, bounds.y + 200);
    await waitForNoSelection(page);

    // Tap the bin to select it
    const bin = page.locator('[data-bin-id]').first();
    await bin.click();
    await waitForBinSelected(bin);
  });

  test('drag works after movement threshold', async ({ page }) => {
    // Create and select a bin
    const bin = await drawBinOnGrid(page, 30, 30, 100, 100);
    await waitForBinCount(page, 1);
    await waitForBinSelected(bin);

    // Get bin's initial position
    const binBox = await bin.boundingBox();
    if (!binBox) throw new Error('Bin not found');

    const centerX = binBox.x + binBox.width / 2;
    const centerY = binBox.y + binBox.height / 2;

    // Tap to re-select (touch devices select on tap, drag on move > 10px)
    await page.mouse.click(centerX, centerY);
    await waitForBinSelected(bin);

    // Now start a drag gesture that exceeds the 10px movement threshold
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    // Move more than 10px to trigger drag
    await page.mouse.move(centerX + 60, centerY + 60, { steps: 10 });
    await page.mouse.up();

    // Verify bin moved - new bounding box should differ
    const binBoxAfter = await bin.boundingBox();
    if (!binBoxAfter) throw new Error('Bin not found after drag');

    // The bin should have moved (at least one axis changed)
    const moved = binBoxAfter.x !== binBox.x || binBoxAfter.y !== binBox.y;
    expect(moved).toBe(true);
  });

  test('interaction state does not get stuck', async ({ page }) => {
    // Verify that after a complete draw gesture, there are no orphan interactions
    // that would hide resize handles or block further interactions.
    const bounds = await getGridBounds(page);

    // Draw a bin
    await page.mouse.move(bounds.x + 30, bounds.y + 30);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 100, bounds.y + 100, { steps: 5 });
    await page.mouse.up();
    await waitForBinCount(page, 1);

    // The bin should be selectable (interaction is cleared)
    const bin = page.locator('[data-bin-id]').first();
    await bin.click();
    await waitForBinSelected(bin);

    // Resize handles should be visible for selected bin (proves interaction is null)
    await expect(page.locator('.resize-handle').first()).toBeVisible({ timeout: 3000 });
  });

  test('resize handle responds to touch', async ({ page }) => {
    // Create and select a bin so resize handles appear
    const bin = await drawBinOnGrid(page, 30, 30, 100, 100);
    await waitForBinCount(page, 1);
    await waitForBinSelected(bin);

    // Resize handles should be visible
    const handles = page.locator('.resize-handle');
    await expect(handles.first()).toBeVisible({ timeout: 3000 });

    // Get the bin's initial dimensions
    const binBox = await bin.boundingBox();
    if (!binBox) throw new Error('Bin not found');

    // Find the east (right-edge) resize handle for a horizontal resize
    const handle = page.getByLabel('Resize right edge');
    await expect(handle).toBeVisible({ timeout: 3000 });
    const handleBox = await handle.boundingBox();
    if (!handleBox) throw new Error('Resize handle not found');

    const handleCenterX = handleBox.x + handleBox.width / 2;
    const handleCenterY = handleBox.y + handleBox.height / 2;

    // Drag the resize handle outward
    await page.mouse.move(handleCenterX, handleCenterY);
    await page.mouse.down();
    await page.mouse.move(handleCenterX + 50, handleCenterY, { steps: 5 });
    await page.mouse.up();

    // Verify the bin actually changed size (width should have increased)
    const binBoxAfter = await bin.boundingBox();
    if (!binBoxAfter) throw new Error('Bin not found after resize');
    expect(binBoxAfter.width).toBeGreaterThan(binBox.width);

    // After releasing, interaction should be cleared - verify by checking
    // the bin is still selectable and handles reappear
    await bin.click();
    await waitForBinSelected(bin);
    await expect(handles.first()).toBeVisible({ timeout: 3000 });
  });

  test('multiple sequential draw gestures all succeed', async ({ page }) => {
    // Verify that drawing multiple bins in sequence doesn't leave
    // interaction state stuck, which would block subsequent draws.
    const bounds = await getGridBounds(page);

    // Draw first bin (top-left area)
    await page.mouse.move(bounds.x + 20, bounds.y + 20);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 70, bounds.y + 70, { steps: 3 });
    await page.mouse.up();
    await waitForBinCount(page, 1);

    // Draw second bin (top-right area)
    await page.mouse.move(bounds.x + 100, bounds.y + 20);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 150, bounds.y + 70, { steps: 3 });
    await page.mouse.up();
    await waitForBinCount(page, 2);

    // Draw third bin (bottom area)
    await page.mouse.move(bounds.x + 20, bounds.y + 100);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 70, bounds.y + 150, { steps: 3 });
    await page.mouse.up();
    await waitForBinCount(page, 3);
  });
});

/**
 * The browser sends a tap's click to whatever is under the finger once it lifts.
 * The tap that adds or selects a small bin brings the design button to that very place.
 */
test.describe('Taps on a small bin on a touch tablet', () => {
  test.skip(BUILT_APP, 'seedBins needs the dev server');
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch tablet mode');

  for (const { size, viewport } of [
    { size: 2, viewport: { width: 1024, height: 768 } },
    { size: 1, viewport: { width: 800, height: 1180 } },
  ]) {
    test.describe(`${size}x${size} at ${viewport.width} px`, () => {
      test.use({ viewport, isMobile: true, hasTouch: true });

      test('a tap only adds or selects one, and a double-tap opens the inspector', async ({
        page,
      }) => {
        await page.goto('/');
        await waitForAppReady(page);
        const [first, second, loaded] = await seedBins(page, [
          { x: 0, y: 1, width: size, depth: size, label: 'First' },
          { x: 3, y: 1, width: size, depth: size, label: 'Second' },
          { x: 5, y: 5, width: 2, depth: 2, label: 'Loaded' },
        ]);
        const inspector = getInspector(page);
        const collapse = inspector.getByRole('button', { name: 'Collapse right panel' });
        if (viewport.width >= 900) await collapse.tap();

        const bin = (id: string) => page.locator(`[data-bin-id="${id}"]`);
        const tapBin = async (id: string, times: number) => {
          const box = await bin(id).boundingBox();
          if (!box) throw new Error(`Bin ${id} is not on the grid`);
          for (let i = 0; i < times; i++) {
            await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
          }
        };

        // The button's code loads with the first selection.
        await tapBin(loaded, 1);
        await expect(page.locator('[data-selected-bin-action] button')).toBeVisible();

        const left = await bin(first).boundingBox();
        const right = await bin(second).boundingBox();
        if (!left || !right) throw new Error('The bins are not on the grid');
        const cell = (right.x - left.x) / 3;
        await page.touchscreen.tap(right.x + cell / 2, right.y + right.height - cell * 3.5);
        await waitForBinCount(page, 4);
        await expect(page.locator('[data-bin-id][aria-pressed="true"]')).toHaveCount(1);
        await expect(page).not.toHaveURL(/designer/);

        await tapBin(first, 1);
        await waitForBinSelected(bin(first));
        await expect(page.locator('[data-selected-bin-action] button')).toBeVisible();
        await expect(page.getByText('Design created and linked to bin')).toHaveCount(0);

        await tapBin(second, 2);
        await expect(inspector.getByRole('button', { name: 'Design this bin' })).toBeInViewport();
        await expect(page).not.toHaveURL(/designer/);
      });
    });
  }
});
