import { test, expect, waitForAppReady } from './fixtures';

declare global {
  interface Window {
    __rawKeys?: Set<string>;
  }
}

/** The English text: a chunk in the built app, a module on the dev server. */
const ENGLISH_TEXT = /\/(?:assets\/en-[\w-]{8}\.js|src\/i18n\/locales\/en\.json)/;
const TEXT_DELAY_MS = 1500;

test.describe('Text on a first visit', () => {
  for (const path of ['/', '/designer']) {
    test(`${path} never shows a raw translation key while the text loads`, async ({ page }) => {
      let delayed = 0;
      await page.route(ENGLISH_TEXT, async (route) => {
        delayed += 1;
        await new Promise((resolve) => setTimeout(resolve, TEXT_DELAY_MS));
        await route.continue();
      });
      await page.addInitScript(() => {
        const seen = new Set<string>();
        window.__rawKeys = seen;
        setInterval(() => {
          const text = document.getElementById('root')?.innerText ?? '';
          for (const [key] of text.matchAll(/\b[a-z][A-Za-z]+(?:\.[A-Za-z_]+)+\b/g)) seen.add(key);
        }, 20);
      });

      await page.goto(path);
      if (path === '/') await waitForAppReady(page);
      else await page.locator('canvas').first().waitFor();

      expect(delayed, 'the test found no request for the English text').toBeGreaterThan(0);
      const rawKeys = await page.evaluate(() => [...(window.__rawKeys ?? ['no check ran'])]);
      expect(rawKeys).toEqual([]);
    });
  }
});
