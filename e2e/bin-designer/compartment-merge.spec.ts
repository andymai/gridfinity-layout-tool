import type { Locator, Page } from '@playwright/test';
import { test, expect, clearAllStorage, waitForCanvas } from '../fixtures';

async function setGrid(page: Page, cols: number, rows: number): Promise<Locator> {
  const columns = page.getByRole('spinbutton', { name: 'Columns', exact: true }).first();
  await columns.fill(String(cols));
  await columns.blur();
  await expect(
    page.getByRole('application', { name: `Compartment grid, ${cols} by 1`, exact: true })
  ).toBeVisible();

  const rowCount = page.getByRole('spinbutton', { name: 'Rows', exact: true }).first();
  await rowCount.fill(String(rows));
  await rowCount.blur();
  const grid = page.getByRole('application', {
    name: `Compartment grid, ${cols} by ${rows}`,
    exact: true,
  });
  await grid.scrollIntoViewIfNeeded();
  return grid;
}

async function boxOf(target: Locator): Promise<{ x: number; y: number; w: number; h: number }> {
  const box = await target.boundingBox();
  if (!box) throw new Error('The target has no box on the page');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, w: box.width, h: box.height };
}

test.describe('Bin Designer: merge compartments by a drag', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/designer');
    await clearAllStorage(page);
    await page.reload();
    await waitForCanvas(page, 60_000);
  });

  test.afterEach(async ({ page }) => {
    await clearAllStorage(page);
  });

  for (const { cols, rows, from, to, merged } of [
    { cols: 9, rows: 2, from: 'Cell 5, 1', to: 'Cell 6, 1', merged: /, 2×1/ },
    { cols: 2, rows: 9, from: 'Cell 1, 5', to: 'Cell 1, 6', merged: /, 1×2/ },
  ]) {
    test(`merges two cells from the middle of a cell on a ${cols} by ${rows} grid`, async ({
      page,
    }) => {
      const grid = await setGrid(page, cols, rows);
      const start = grid.getByRole('button', { name: from, exact: true });
      const end = grid.getByRole('button', { name: to, exact: true });
      const a = await boxOf(start);
      const b = await boxOf(end);

      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 5 });
      await expect(start).toHaveAttribute('aria-pressed', 'true');
      await expect(end).toHaveAttribute('aria-pressed', 'true');
      await page.mouse.up();

      await expect(grid.getByRole('button', { name: merged })).toHaveCount(1);
    });
  }

  test('keeps each divider button to a quarter of a cell, and a click still selects it', async ({
    page,
  }) => {
    const grid = await setGrid(page, 9, 2);
    const cell = await boxOf(grid.getByRole('button', { name: 'Cell 5, 1', exact: true }));
    const vertical = grid.getByRole('button', {
      name: 'Edit divider between Comp 5 and Comp 6',
      exact: true,
    });
    const horizontal = grid.getByRole('button', {
      name: 'Edit divider between Comp 5 and Comp 14',
      exact: true,
    });

    expect((await boxOf(vertical)).w).toBeLessThanOrEqual(Math.min(cell.w / 4, 14) + 0.5);
    expect((await boxOf(horizontal)).h).toBeLessThanOrEqual(Math.min(cell.h / 4, 14) + 0.5);

    await vertical.click();
    await expect(vertical).toHaveAttribute('aria-pressed', 'true');
  });
});
