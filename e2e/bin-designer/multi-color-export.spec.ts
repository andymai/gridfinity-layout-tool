/**
 * Pins the multi-color 3MF export contract end-to-end through the current
 * export dialog: faces tagged via `collectOrigins` (body + lip-grid cells)
 * must reach the final 3MF as distinct filament materials. Failure mode if
 * this regresses: every `<triangle>` carries the same `paint_color`, i.e. one
 * color for the bin.
 *
 * Exercises two mechanisms in one export, because the kernel warmup makes a
 * second export prohibitively slow: the lip color grid (a single corner split
 * into two Z bands) and the bottom accent band (a plane cut, classified by
 * height rather than by face tag). Body + two lip bands + the accent gives
 * four filaments.
 */

import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs';

const BODY_HEX = '#00aaff';
const BAND1_HEX = '#ff0066';
const BAND2_HEX = '#22cc44';
const BOTTOM_ACCENT_HEX = '#8811dd';

test.describe('Bin Designer — multi-color 3MF export', () => {
  test('exports a 3MF with body, two lip-band, and accent-band materials', async ({ page }) => {
    // The export runs the OCCT kernel and writes a 3MF; with the kernel warmup
    // and download waits this can't fit Playwright's 30s default.
    test.setTimeout(120_000);

    await page.goto('/designer');
    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 60000 });

    // The per-zone editors only render once the per-design multi-color toggle
    // is on (the lab flag merely reveals the section). Guard on aria-checked so
    // a future default-on UI doesn't get toggled back off.
    const enableMC = page.getByRole('switch', { name: /multi-color/i }).first();
    await enableMC.waitFor({ state: 'visible', timeout: 10000 });
    if ((await enableMC.getAttribute('aria-checked')) !== 'true') {
      await enableMC.click();
    }

    await setZoneColor(page, /^Body: /i, BODY_HEX);

    // Split the lip into two Z bands and color each distinctly.
    await page.getByRole('switch', { name: 'Split into color zones', exact: true }).click();
    await page.getByRole('radiogroup', { name: 'Bands' }).getByRole('radio', { name: '2' }).click();
    await setZoneColor(page, /^Stacking Lip · Band 1: /i, BAND1_HEX);
    await setZoneColor(page, /^Stacking Lip · Band 2: /i, BAND2_HEX);

    // The bottom accent is a plane cut, not a face tag, so it reaches the
    // exporter by a different route than every zone above — the band is absent
    // from params until this click, which is what makes it worth pinning here.
    await page.getByRole('switch', { name: 'Bottom accent', exact: true }).click();
    // Entering the height in layers must still store mm; if it ever stored a
    // layer count the band would resolve ~5x too small and vanish from the cut.
    await page
      .getByRole('radiogroup', { name: 'Band height unit' })
      .getByRole('radio', { name: 'layers' })
      .click();
    await setZoneColor(page, /^Bottom accent: /i, BOTTOM_ACCENT_HEX);

    // Open the export dialog. The trigger is `disabled` whenever the preview
    // mesh is mid-regeneration — and the preview regenerates continuously — so
    // it flickers and a normal click never settles as "stable". dispatchEvent
    // fires the React handler without Playwright's stability wait; poll until
    // the dialog's 3MF radio appears. Phones keep Export in the header's menu,
    // where the item is disabled for the same reason.
    const isPhone = (page.viewportSize()?.width ?? 1280) < 768;
    const exportTrigger = page.getByRole('button', { name: 'Export bin as STL' });
    const menuTrigger = page.getByRole('button', { name: 'More links' });
    const menuExport = page.getByRole('menuitem', { name: 'Export', exact: true });
    const threeMfRadio = page.getByRole('radio', { name: '3MF' });
    await expect
      .poll(
        async () => {
          if (isPhone) {
            if (!(await menuExport.isVisible().catch(() => false))) {
              await menuTrigger.click().catch(() => {});
            }
            const disabled = await menuExport.getAttribute('aria-disabled').catch(() => 'true');
            if (disabled !== 'true') {
              await menuExport.dispatchEvent('click').catch(() => {});
            }
          } else if (await exportTrigger.isEnabled().catch(() => false)) {
            await exportTrigger.dispatchEvent('click').catch(() => {});
          }
          return threeMfRadio.isVisible().catch(() => false);
        },
        { timeout: 60_000, intervals: [300, 600, 1000] }
      )
      .toBe(true);

    const dialog = page.getByRole('dialog');

    // Multi-color auto-selects 3MF (STL/STEP drop color and are disabled), but
    // assert it explicitly so the rest of the flow is deterministic.
    await threeMfRadio.click();

    // The download button reads "Preparing engine…" until the kernel is warm,
    // then becomes "Download 3MF" — wait for that enabled state.
    const downloadButton = dialog.getByRole('button', { name: 'Download 3MF' });
    await expect(downloadButton).toBeEnabled({ timeout: 90_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 90_000 });
    await downloadButton.click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    const buf = fs.readFileSync(downloadPath);
    const entries = unzipSync(new Uint8Array(buf));
    expect(entries['3D/3dmodel.model']).toBeDefined();
    const xml = strFromU8(entries['3D/3dmodel.model']);

    // A settings file would replace the user's slicer profile on import.
    expect(entries['Metadata/project_settings.config']).toBeUndefined();

    const triangleMatches = xml.match(/<triangle\b[^/]*paint_color="([^"]+)"/g) ?? [];
    expect(triangleMatches.length).toBeGreaterThan(0);
    const distinctCodes = new Set(triangleMatches.map((m) => /paint_color="([^"]+)"/.exec(m)?.[1]));
    // Every triangle carries an explicit code. Body, two lip bands and the
    // accent band are four filaments; the zones left at the default grey
    // (the base, at least) share a fifth.
    expect(distinctCodes.size).toBe(5);

    // Build item must carry a centering transform so the bin opens on the
    // plate, not at the bed corner.
    expect(xml).toMatch(/<item objectid="\d+" transform="1 0 0 0 1 0 0 0 1 [^"]+" \/>/);
  });
});

async function setZoneColor(page: Page, namePattern: RegExp, hex: string): Promise<void> {
  const trigger = page.getByRole('button', { name: namePattern });
  await expect(trigger).toBeVisible({ timeout: 5000 });
  await trigger.click();
  const popover = page.locator('[role="dialog"]').last();
  await popover.getByRole('textbox').first().fill(hex);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  // The picker button's aria-label is `${label}: ${hex}` — waiting for it to
  // update is a deterministic signal the color landed in the store.
  await expect(page.getByRole('button', { name: new RegExp(`${hex}$`, 'i') })).toBeVisible({
    timeout: 5000,
  });
}
