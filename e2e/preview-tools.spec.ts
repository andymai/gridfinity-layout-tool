/** The controls on the 3D previews, which need a real canvas to press on. */
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.use({
  launchOptions: { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] },
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function open(page: Page, path: string): Promise<void> {
  test.setTimeout(120_000);
  // The first-visit card takes the first Escape.
  await page.addLocatorHandler(button(page, 'Got it'), (gotIt) => gotIt.click());
  await page.goto(path);
  await expect(button(page, 'Cut view')).toBeVisible({ timeout: 60_000 });
}

test.describe('3D preview controls', () => {
  test.skip(({ isMobile }) => isMobile, 'The bars fold into icons on a phone');

  test('a click on a wall selects it, and Escape lets it go', async ({ page }) => {
    await open(page, '/designer');
    const edit = page.getByRole('toolbar', { name: 'Front wall' }).getByRole('button', {
      name: 'Edit',
      exact: true,
    });
    await page.keyboard.press('1');
    // Until the exact model has built, a click selects nothing.
    await expect(async () => {
      const box = await page.locator('canvas').first().boundingBox();
      if (!box) throw new Error('the preview has no canvas');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.57);
      await expect(edit).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 60_000 });

    await edit.click();
    await expect(page.getByText('Wall thickness', { exact: true }).first()).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(edit).toHaveCount(0);
  });

  for (const path of ['/designer', '/baseplate']) {
    test(`Cut view opens on ${path}, and Reset view ends it`, async ({ page }) => {
      await open(page, path);
      await button(page, 'Cut view').click();
      const panel = page.getByRole('region', { name: 'Cut view' });
      await expect(panel.getByRole('slider')).toBeVisible();
      await button(page, 'Reset view').click();
      await expect(panel).toHaveCount(0);
    });

    test(`Display on ${path} draws the model one way at a time`, async ({ page }) => {
      await open(page, path);
      await button(page, 'Display').click();
      const look = (name: string) => page.getByRole('radio', { name, exact: true });
      await expect(look('Solid')).toBeChecked();
      await look('X-ray').click();
      await expect(look('X-ray')).toBeChecked();
      await look('Lines').click();
      await expect(look('X-ray')).not.toBeChecked();
    });
  }
});
