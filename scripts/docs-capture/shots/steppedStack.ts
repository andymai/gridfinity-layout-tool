import type { Locator } from '@playwright/test';
import { WORKSHOP_CATEGORIES } from '../fixtures';
import { label } from '../labels';
import { DESKTOP, frameAround, pad } from '../session';
import type { DocsSession, Shot } from '../session';
import { grid } from './layoutEditor';
import { STAGE, expandPreview, fitPreview } from './layouts';
import { openLinkedLayout, waitLinkedMeshes } from './recipes';
import type { LinkedLayout } from './recipes';

const PARTS_DRAWER: LinkedLayout = {
  name: 'Parts drawer',
  width: 4,
  depth: 4,
  height: 16,
  categories: WORKSHOP_CATEGORIES,
  layers: [{ name: 'Layer 1', height: 4 }],
  bins: [
    { x: 0, y: 0, w: 2, d: 4, h: 4, label: 'Screws', cat: 'Fasteners', design: 'low' },
    { x: 2, y: 0, w: 2, d: 4, h: 4, label: 'Washers', cat: 'Bits', design: 'low' },
  ],
};

const LOW_FRONT = {
  low: {
    name: 'Parts bin',
    params: {
      width: 2,
      depth: 4,
      height: 4,
      base: { stackingLip: true },
      lowFront: { side: 'front', heightMm: 10, angleDeg: 50 },
    },
  },
};

async function openDialog(s: DocsSession, bin: string): Promise<Locator> {
  const box = await s.box(s.page.locator('[data-bin-id]', { hasText: bin }).first());
  await s.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await s.ui.warm(20);
  await s.dismissToasts();
  await s.page
    .getByRole('button', { name: label('designLinking.steppedStack.open'), exact: true })
    .first()
    // A first-use tip can cover the button, and a real click would land on it.
    .dispatchEvent('click');
  const dialog = s.page.getByRole('dialog').first();
  await s.until(dialog.getByRole('img'));
  return dialog;
}

const steppedStackDialog: Shot = {
  id: 'layouts-layers-stepped-dialog',
  kind: 'still',
  async take(s) {
    await openLinkedLayout(s, PARTS_DRAWER, LOW_FRONT);
    await s.ui.hideCursor();
    const dialog = await openDialog(s, 'Screws');
    await s.page.mouse.move(DESKTOP.width - 10, DESKTOP.height - 10);
    await s.ui.warm(20);
    await s.dismissToasts();
    await s.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await s.ui.warm(10);
    await s.still(pad(await s.box(dialog), 3, DESKTOP));
  },
};

const steppedStackBuilt: Shot = {
  id: 'layouts-layers-stepped-stack',
  kind: 'still',
  async take(s) {
    await openLinkedLayout(s, PARTS_DRAWER, LOW_FRONT);
    await s.ui.hideCursor();
    for (const bin of ['Washers', 'Screws']) {
      const dialog = await openDialog(s, bin);
      await dialog
        .getByRole('button', { name: label('designLinking.steppedStack.confirm'), exact: true })
        .click({ force: true });
      await dialog.waitFor({ state: 'detached' });
      await s.until(grid(s.page));
      // The second bin sits under the active layer after the first build.
      await s.page.keyboard.press('s');
      await s.page.keyboard.press('s');
      await s.ui.warm(20);
    }
    await s.page.keyboard.press('Escape');
    await s.dismissToasts();
    await expandPreview(s);
    await s.page
      .getByRole('button', { name: label('grid.all'), exact: true })
      .click({ force: true });
    await waitLinkedMeshes(s, 3);
    const bins = await fitPreview(s, 520, [DESKTOP.width / 2, STAGE.y + 360]);
    await s.still(frameAround(bins, 40, 4 / 3, STAGE));
  },
};

export const STEPPED_STACK: readonly Shot[] = [steppedStackDialog, steppedStackBuilt];
