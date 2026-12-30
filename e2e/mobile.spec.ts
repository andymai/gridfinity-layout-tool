import {
  test,
  expect,
  MOBILE_VIEWPORT,
  waitForMobileAppReady,
  getBottomNav,
  getGridBounds,
  waitForBinCount,
  waitForDialog,
  waitForDialogClosed,
  waitForBinSelected,
  clearAllStorage,
  resetViewport,
  getActiveDialog,
} from './fixtures';
import type { Locator } from '@playwright/test';

test.describe('Mobile Layout', () => {
  test.beforeEach(async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto('/');
    await clearAllStorage(page);
    await page.reload();
    await waitForMobileAppReady(page);
  });

  test.afterEach(async ({ page }) => {
    await clearAllStorage(page);
    // CRITICAL: Reset viewport after mobile tests to prevent pollution
    await resetViewport(page);

    // Close any lingering dialogs
    const dialogs = getActiveDialog(page);
    if ((await dialogs.count()) > 0) {
      await page.keyboard.press('Escape');
      await dialogs.waitFor({ state: 'detached', timeout: 1000 }).catch(() => {});
    }
  });

  test('shows mobile layout on small viewport', async ({ page }) => {
    // Bottom navigation should be visible (mobile-only component)
    const bottomNav = getBottomNav(page);
    await expect(bottomNav).toBeVisible();

    // Should have the navigation tabs
    await expect(bottomNav.getByRole('button', { name: 'Layers', exact: true })).toBeVisible();
    await expect(bottomNav.getByRole('button', { name: 'Categories', exact: true })).toBeVisible();
    await expect(bottomNav.getByRole('button', { name: 'Bin', exact: true })).toBeVisible();
  });

  test('mobile header shows layout name', async ({ page }) => {
    // Mobile header should show the layout name
    await expect(page.getByText('Untitled layout')).toBeVisible();
  });

  test('can open layers panel from bottom nav', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // Tap layers button
    await bottomNav.getByRole('button', { name: 'Layers', exact: true }).click();

    // Bottom sheet should open - look for the dialog
    await waitForDialog(page);
    const sheet = getActiveDialog(page);

    // Sheet should contain layer management content - look for "Add layer" button
    await expect(sheet.getByRole('button', { name: /add.*layer/i })).toBeVisible();
  });

  test('can open categories panel from bottom nav', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // Tap categories button
    await bottomNav.getByRole('button', { name: 'Categories', exact: true }).click();

    // Bottom sheet should open
    await waitForDialog(page);
    const sheet = getActiveDialog(page);

    // Should see default categories in the sheet
    await expect(sheet.getByText('Coral')).toBeVisible();
  });

  test('can close bottom sheet with escape key', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // Open layers panel
    await bottomNav.getByRole('button', { name: 'Layers', exact: true }).click();

    // Sheet should be visible
    await waitForDialog(page);

    // Close using Escape key
    await page.keyboard.press('Escape');

    // Sheet should be closed
    await waitForDialogClosed(page);
  });

  test('can add bin by tapping on grid', async ({ page }) => {
    // Get grid bounds and tap to create a bin
    const bounds = await getGridBounds(page);

    // Tap on grid to add a 1x1 bin
    await page.mouse.click(bounds.x + 50, bounds.y + 50);

    // Should have created a bin
    await waitForBinCount(page, 1);
  });

  test('bin panel shows selected bin details', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // First create a bin by clicking on grid
    const bounds = await getGridBounds(page);
    await page.mouse.click(bounds.x + 50, bounds.y + 50);

    // Wait for bin to appear
    await waitForBinCount(page, 1);
    const bin = page.locator('[data-bin-id]').first();

    // Click on the bin to select it
    await bin.click();
    await waitForBinSelected(bin);

    // Open Bin panel via bottom nav
    await bottomNav.getByRole('button', { name: 'Bin', exact: true }).click();

    // Inspector should open in bottom sheet showing bin details
    await waitForDialog(page);
    const sheet = getActiveDialog(page);
    await expect(sheet.getByRole('heading', { name: /^\d×\d Bin$/ })).toBeVisible({
      timeout: 5000,
    });
  });

  test('switching panels via escape and reopen', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // Open layers panel
    await bottomNav.getByRole('button', { name: 'Layers', exact: true }).click();

    // Verify layers panel is open
    await waitForDialog(page);
    const sheet = getActiveDialog(page);
    await expect(sheet.getByRole('button', { name: /add.*layer/i })).toBeVisible();

    // Close the sheet via Escape key (sheet intercepts nav clicks when open)
    await page.keyboard.press('Escape');
    await waitForDialogClosed(page);

    // Now open categories
    await bottomNav.getByRole('button', { name: 'Categories', exact: true }).click();

    // Categories should now be visible
    await waitForDialog(page);
    await expect(sheet.getByText('Coral')).toBeVisible();
  });

  test('mobile settings panel is accessible', async ({ page }) => {
    // Look for settings/menu button in header
    const settingsButton = page.getByRole('button', { name: /settings|menu/i }).first();
    if (await settingsButton.isVisible()) {
      await settingsButton.click();

      // Settings panel should show drawer settings
      await waitForDialog(page);
    }
  });

  test('settings keep the half-column sides apart from the drawer shape row', async ({ page }) => {
    await page.getByRole('button', { name: 'Open settings', exact: true }).click();
    await waitForDialog(page);
    const sheet = getActiveDialog(page);
    const width = sheet.getByRole('spinbutton', { name: 'Drawer width in grid units' });
    const depth = sheet.getByRole('spinbutton', { name: 'Drawer depth in grid units' });
    const shapeRow = sheet.locator('[data-help-target="drawer-shape"]');
    // The frame around a pair of side buttons.
    const sides = (button: string) =>
      sheet.getByRole('button', { name: button, exact: true }).locator('..');
    const gap = async (above: Locator, below: Locator) => {
      const [a, b] = await Promise.all([above.boundingBox(), below.boundingBox()]);
      if (!a || !b) throw new Error('a row of the settings is not on the screen');
      return b.y - (a.y + a.height);
    };

    await width.fill('10.5');
    await width.press('Enter');
    await expect(sides('Right')).toBeVisible();
    const belowWidth = await gap(sides('Right'), shapeRow);

    await depth.fill('8.5');
    await depth.press('Enter');
    await expect(sides('Top')).toBeVisible();
    const insideGroup = await gap(sides('Right'), sides('Top'));

    // The whole shape row is a tap target, so a row right under the sides opens its editor.
    expect(insideGroup).toBeGreaterThan(0);
    expect(belowWidth).toBeGreaterThan(insideGroup);
    expect(await gap(sides('Top'), shapeRow)).toBeGreaterThan(insideGroup);
  });

  test('mobile help modal can be opened', async ({ page }) => {
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('button', { name: 'Help', exact: true })
      .click();

    const help = page.getByRole('dialog', { name: 'Help', exact: true });
    await expect(help).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await help.getByPlaceholder('Search settings and shortcuts...').fill('lid');
    await expect(help.getByRole('listitem').first()).toBeVisible();
    await help.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(help).toBeHidden();
  });

  test('grid is scrollable/pannable on mobile', async ({ page }) => {
    // Verify the grid is visible and can be interacted with
    const grid = page.locator('[role="application"]');
    await expect(grid).toBeVisible();

    // Grid should have reasonable dimensions
    const bounds = await grid.boundingBox();
    expect(bounds?.width).toBeGreaterThan(100);
    expect(bounds?.height).toBeGreaterThan(100);
  });

  test('bottom nav highlights active tab', async ({ page }) => {
    const bottomNav = getBottomNav(page);

    // Click layers
    const layersTab = bottomNav.getByRole('button', { name: 'Layers', exact: true });
    await layersTab.click();
    await waitForDialog(page);

    // Layers tab should now be active (has aria-pressed="true")
    await expect(layersTab).toHaveAttribute('aria-pressed', 'true');

    // And panel should be open - look for Add Layer button which is unique to layers panel
    const sheet = getActiveDialog(page);
    await expect(sheet.getByRole('button', { name: /add.*layer/i })).toBeVisible();
  });
});

for (const [locale, title] of [
  ['en-US', 'Help'],
  ['de-DE', 'Hilfe'],
]) {
  test.describe(`Help window of Bins on a phone in ${locale}`, () => {
    test.use({ locale, viewport: { width: 390, height: 844 } });

    test('shows the whole hint of the search field', async ({ page }) => {
      await page.goto('/designer');
      await page.getByRole('main').first().waitFor();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('open-help-modal')));

      const search = page.getByRole('dialog', { name: title, exact: true }).getByRole('textbox');
      await expect(search).toBeVisible();
      const room = await search.evaluate((field: HTMLInputElement) => {
        const touchFontSize = '16px';
        field.style.setProperty('font-size', touchFontSize, 'important');
        const style = getComputedStyle(field);
        const text = document.createElement('canvas').getContext('2d');
        if (!text) throw new Error('no canvas');
        text.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        return field.clientWidth - padding - text.measureText(field.placeholder).width;
      });
      expect(room).toBeGreaterThanOrEqual(0);
    });
  });
}
