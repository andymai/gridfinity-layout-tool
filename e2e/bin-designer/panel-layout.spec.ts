import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';

/**
 * Layout guard for the bin designer's settings panel.
 *
 * This lives in e2e because the faults are geometric: jsdom performs no
 * layout, so a control that spills out of its row or a label that wraps is
 * invisible to a unit test. Each run opens every group of one panel view at
 * one panel width, turns on the features that reveal the most controls, and
 * measures the rendered boxes.
 *
 * KNOWN_LAYOUT_FAULTS is a ratchet. A fault that is not listed fails, and a
 * listed fault that no longer occurs fails too, so a fix must delete its entry
 * and the list can only shrink. Adding an entry is loosening the guard.
 */

const KNOWN_LAYOUT_FAULTS: readonly string[] = [
  'rail@280 clipped [bd-colors] "Label tab"',
  'rail@280 clipped [bd-colors] "Stacking lip"',
  'rail@280 clipped [bd-label-tabs] "Label tab"',
  'rail@280 clipped [bd-label-tabs] "Text color"',
  'rail@280 clipped [bd-type] "Text color"',
  'rail@280 h-scroll',
  'rail@280 spill [bd-dimensions] "Increase Depth"',
  'rail@280 spill [bd-dimensions] "Increase Width"',
  'rail@280 spill [bd-lid] "100"',
  'rail@280 spill [bd-lid] "div"',
  'rail@280 spill [bd-wall-cutouts] "Auto"',
  'rail@280 spill [bd-wall-cutouts] "Decrease Height (%)"',
  'rail@280 spill [bd-wall-cutouts] "Decrease Span (%)"',
  'rail@280 spill [bd-wall-cutouts] "Decrease Top corner radius (mm)"',
  'rail@280 spill [bd-walls] "0.4"',
  'rail@280 spill [bd-walls] "2.6"',
  'rail@280 wraps "Bins other makers shared"',
  'rail@280 wraps [bd-base] "Base only"',
  'rail@280 wraps [bd-interior] "Custom cutouts"',
  'rail@280 wraps [bd-interior] "Removable dividers"',
  'rail@280 wraps [bd-label-tabs] "One per compartment"',
  'rail@280 wraps [bd-label-tabs] "Swappable label"',
  'rail@280 wraps [bd-label-tabs] "Through-cut"',
  'rail@280 wraps [bd-type] "Bold sans caps"',
  'rail@280 wraps [bd-type] "Monospace caps"',
  'rail@280 wraps [bd-type] "Tall narrow caps"',
  'rail@280 wraps [bd-type] "The default look"',
  'rail@280 wraps [bd-type] "Through-cut"',
  'rail@280 wraps [bd-wall-cutouts] "U-shape"',
  'rail@280 wraps [bd-wall-style] "Preview plates"',
  'rail@480 spill [bd-lid] "100"',
  'rail@480 spill [bd-lid] "div"',
  'rail@480 spill [bd-walls] "0.4"',
  'rail@480 spill [bd-walls] "2.6"',
  'scroll@280 spill [bd-lid] "100"',
  'scroll@280 spill [bd-lid] "div"',
  'scroll@280 spill [bd-wall-cutouts] "Auto"',
  'scroll@280 spill [bd-wall-cutouts] "Decrease Height (%)"',
  'scroll@280 spill [bd-wall-cutouts] "Decrease Span (%)"',
  'scroll@280 spill [bd-wall-cutouts] "Decrease Top corner radius (mm)"',
  'scroll@280 spill [bd-walls] "0.4"',
  'scroll@280 spill [bd-walls] "2.6"',
  'scroll@280 wraps "Bins other makers shared"',
  'scroll@280 wraps [bd-interior] "Removable dividers"',
  'scroll@280 wraps [bd-label-tabs] "One per compartment"',
  'scroll@480 spill [bd-lid] "100"',
  'scroll@480 spill [bd-lid] "div"',
  'scroll@480 spill [bd-walls] "0.4"',
  'scroll@480 spill [bd-walls] "2.6"',
];

const VIEWS = ['scroll', 'rail'] as const;
const WIDTHS = [280, 480] as const;

const VIEW_MODE_KEY = 'gridfinity-designer-view-mode-v1';
const PANEL_WIDTH_KEY = 'gridfinity-designer-panel-width';

// Focus rings and badge offsets sit a few px outside their parent on purpose.
const SPILL_TOLERANCE_PX = 8;
const SHORT_LABEL_MAX_WORDS = 4;

const SWITCHES = [
  'Stacking lip',
  'Lid',
  'Lid text',
  'Label tabs',
  'Wall text',
  'Label slots',
  'Floor text',
  'Multi-color',
  'Drainage holes',
  'Handles',
  'Pull tab',
  'Wall cutouts',
  'Finger scoop',
  'Interior fillet',
  'Magnet holes',
  'Lightweight floor',
];

const TEXT_BY_NAME: readonly (readonly [string, string])[] = [
  ['Front wall text', 'M3 SOCKET SCREWS'],
  ['Back wall text', 'Spares'],
  ['Floor text', 'Drill bits'],
];

const TEXT_BY_PLACEHOLDER: readonly (readonly [string, string])[] = [
  ['e.g. Cables', 'Fuses'],
  ['e.g. SCREWS', 'Bolts'],
];

test.use({
  viewport: { width: 1440, height: 1000 },
  contextOptions: { reducedMotion: 'reduce' },
  launchOptions: { args: ['--use-gl=angle'] },
});

function panel(page: Page) {
  return page.locator('aside', { has: page.getByPlaceholder(/^Search settings/) });
}

async function enableSwitches(page: Page): Promise<void> {
  // Two passes: turning one feature on reveals switches nested inside it.
  for (let pass = 0; pass < 2; pass++) {
    for (const name of SWITCHES) {
      const toggle = panel(page).getByRole('switch', { name, exact: true }).first();
      if (!(await toggle.isVisible())) continue;
      if ((await toggle.getAttribute('aria-checked')) !== 'false') continue;
      if (await toggle.isDisabled()) continue;
      await toggle.click();
    }
  }
}

async function fillCaptions(page: Page): Promise<void> {
  const fields = [
    ...TEXT_BY_NAME.map(
      ([name, value]) =>
        [panel(page).getByRole('textbox', { name, exact: true }).first(), value] as const
    ),
    ...TEXT_BY_PLACEHOLDER.map(
      ([placeholder, value]) =>
        [panel(page).getByPlaceholder(placeholder, { exact: true }).first(), value] as const
    ),
  ];
  for (const [field, value] of fields) {
    if (!(await field.isVisible())) continue;
    if ((await field.inputValue()) === value) continue;
    await field.fill(value);
    await field.press('Tab');
  }
}

/** Opens every disclosure whose content is a region, skipping menus and popovers. */
async function expandDisclosures(page: Page): Promise<void> {
  const root = panel(page);
  for (let pass = 0; pass < 4; pass++) {
    const opened = await root.evaluate((aside) => {
      const closed = [...aside.querySelectorAll('button[aria-expanded="false"]')].filter(
        (button) =>
          !button.hasAttribute('aria-haspopup') &&
          button.parentElement?.nextElementSibling?.getAttribute('role') === 'region'
      ) as HTMLButtonElement[];
      for (const button of closed) button.click();
      return closed.length;
    });
    if (opened === 0) return;
    await page.waitForTimeout(300);
  }
}

async function settle(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.mouse.move(1400, 500);
  await page.waitForTimeout(300);
}

async function measureFaults(page: Page, prefix: string): Promise<string[]> {
  return panel(page).evaluate(
    (aside, { prefix, spill, maxWords }) => {
      const box = aside.getBoundingClientRect();
      const faults = new Set<string>();
      const visible = (el: Element) =>
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const where = (el: Element) => {
        const target = el.closest('[data-help-target]')?.getAttribute('data-help-target');
        return target ? `[${target}] ` : '';
      };
      const labelOf = (el: Element) => {
        const text = (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim();
        if (text) return text.slice(0, 40);
        const named = el.getAttribute('aria-label') ? el : el.querySelector('[aria-label]');
        return named?.getAttribute('aria-label') ?? el.tagName.toLowerCase();
      };

      for (const el of aside.querySelectorAll('*')) {
        if (!visible(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const style = getComputedStyle(el);
        if (style.position === 'fixed' || el.closest('[role="tooltip"]')) continue;
        // The resize handle straddles the panel edge by design.
        if (el.closest('[role="separator"]')) continue;

        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollWidth > el.clientWidth + 1
        ) {
          faults.add(`${prefix} h-scroll`);
        }

        if (rect.right > box.right + 1 || rect.left < box.left - 1) {
          faults.add(`${prefix} outside ${where(el)}"${labelOf(el)}"`);
          continue;
        }

        const parent = el.parentElement;
        if (parent && parent !== aside && getComputedStyle(parent).overflowX === 'visible') {
          const outer = parent.getBoundingClientRect();
          if (
            outer.width > 0 &&
            (rect.right > outer.right + spill || rect.left < outer.left - spill)
          ) {
            faults.add(`${prefix} spill ${where(el)}"${labelOf(el)}"`);
          }
        }

        const clips =
          style.overflowX === 'hidden' ||
          style.overflowX === 'clip' ||
          style.textOverflow === 'ellipsis';
        if (clips && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
          faults.add(`${prefix} clipped ${where(el)}"${labelOf(el)}"`);
        }

        const role = el.getAttribute('role');
        if (el.tagName === 'BUTTON' || role === 'radio' || role === 'tab') {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent?.trim() ?? '';
            if (!text || !node.parentElement || !visible(node.parentElement)) continue;
            if (text.split(/\s+/).length > maxWords) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const lineTops: number[] = [];
            for (const line of range.getClientRects()) {
              if (line.width > 0 && !lineTops.some((top) => Math.abs(top - line.top) < 4)) {
                lineTops.push(line.top);
              }
            }
            if (lineTops.length > 1)
              faults.add(`${prefix} wraps ${where(el)}"${text.slice(0, 40)}"`);
          }
        }
      }
      return [...faults];
    },
    { prefix, spill: SPILL_TOLERANCE_PX, maxWords: SHORT_LABEL_MAX_WORDS }
  );
}

async function openDesigner(page: Page, view: string, width: number): Promise<void> {
  await page.addInitScript(
    ([modeKey, widthKey, mode, px]) => {
      localStorage.setItem(modeKey, mode);
      localStorage.setItem(widthKey, px);
    },
    [VIEW_MODE_KEY, PANEL_WIDTH_KEY, view, String(width)] as const
  );
  await page.goto('/designer');
  // The production build serves a prerendered panel first, then swaps in the
  // app behind a full-page spinner. Only the live app mounts the 3D canvas.
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 120_000 });
  await expect(page.getByPlaceholder(/^Search settings/)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  await expect
    .poll(async () => Math.round((await panel(page).boundingBox())?.width ?? 0), {
      timeout: 30_000,
    })
    .toBe(width);
}

/** The rail's group tabs, or a single no-op step for the scroll view. */
async function groupSteps(page: Page, view: string): Promise<(() => Promise<void>)[]> {
  if (view === 'scroll') return [async () => {}];
  const tabs = page.getByRole('tablist', { name: 'Panel sections' }).getByRole('tab');
  const steps: (() => Promise<void>)[] = [];
  for (const tab of await tabs.all()) {
    if (await tab.isDisabled()) continue;
    steps.push(async () => {
      await tab.click();
      await page.waitForTimeout(300);
    });
  }
  return steps;
}

test.describe('Bin designer panel layout', () => {
  for (const view of VIEWS) {
    for (const width of WIDTHS) {
      const prefix = `${view}@${width}`;

      test(`${view} view at ${width} px`, async ({ page }) => {
        test.setTimeout(240_000);
        await openDesigner(page, view, width);
        const steps = await groupSteps(page, view);

        // Features turned on in a later group can add controls to an earlier
        // one, so every group is set up before any group is measured.
        for (const open of steps) {
          await open();
          await enableSwitches(page);
          await fillCaptions(page);
          await enableSwitches(page);
        }

        const found = new Set<string>();
        for (const open of steps) {
          await open();
          await expandDisclosures(page);
          await settle(page);
          for (const fault of await measureFaults(page, prefix)) found.add(fault);
        }

        const known = KNOWN_LAYOUT_FAULTS.filter((fault) => fault.startsWith(`${prefix} `));
        expect({
          unexpected: [...found].filter((fault) => !known.includes(fault)).sort(),
          fixedButStillListed: known.filter((fault) => !found.has(fault)),
        }).toEqual({ unexpected: [], fixedButStillListed: [] });
      });
    }
  }
});
