import type { Locator, Page } from '@playwright/test';
import { test, expect, getSidebar, waitForAppReady } from '../fixtures';

// This lives in e2e because the faults are geometric: jsdom performs no
// layout, so a unit test cannot see a control that spills out of its row.
//
// KNOWN_LAYOUT_FAULTS is a ratchet. A listed fault that no longer occurs fails
// too, so a fix must delete its entry. Adding an entry loosens the guard.

const KNOWN_LAYOUT_FAULTS: readonly string[] = [];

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
  ['Floor text to print', 'Drill bits'],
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

async function measureFaults(root: Locator, prefix: string, group: string): Promise<string[]> {
  return root.evaluate(
    (aside, { prefix, group, spill, maxWords }) => {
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
          faults.add(`${prefix} h-scroll ${where(el)}"${group}"`);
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
        if (['BUTTON', 'LABEL'].includes(el.tagName) || role === 'radio' || role === 'tab') {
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
    { prefix, group, spill: SPILL_TOLERANCE_PX, maxWords: SHORT_LABEL_MAX_WORDS }
  );
}

async function seedStorage(
  page: Page,
  entries: readonly (readonly [string, string])[]
): Promise<void> {
  await page.addInitScript((pairs) => {
    try {
      for (const [key, value] of pairs) localStorage.setItem(key, value);
    } catch {
      return;
    }
  }, entries);
}

async function openDesigner(page: Page, view: string, width: number): Promise<void> {
  await seedStorage(page, [
    [VIEW_MODE_KEY, view],
    [PANEL_WIDTH_KEY, String(width)],
  ]);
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

interface GroupStep {
  name: string;
  open: () => Promise<void>;
}

async function groupSteps(page: Page, view: string): Promise<GroupStep[]> {
  if (view === 'scroll') return [{ name: 'all groups', open: async () => {} }];
  const tabs = page.getByRole('tablist', { name: 'Panel sections' }).getByRole('tab');
  const steps: GroupStep[] = [];
  for (const tab of await tabs.all()) {
    if (await tab.isDisabled()) continue;
    const name = await tab.evaluate((el) => {
      const labelledBy = el.getAttribute('aria-labelledby');
      const byId = labelledBy ? document.getElementById(labelledBy)?.textContent : null;
      return (el.getAttribute('aria-label') ?? byId ?? (el as HTMLElement).innerText).trim();
    });
    steps.push({
      name,
      open: async () => {
        await tab.click();
        await page.waitForTimeout(300);
      },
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
        for (const { open } of steps) {
          await open();
          await enableSwitches(page);
          await fillCaptions(page);
          await enableSwitches(page);
        }

        const found = new Set<string>();
        for (const { name, open } of steps) {
          await open();
          await expandDisclosures(page);
          await settle(page);
          for (const fault of await measureFaults(panel(page), prefix, name)) found.add(fault);
        }

        expectKnownFaults(prefix, found);
      });
    }
  }
});

test.describe('Bin designer with one section open', () => {
  async function look(page: Page) {
    return panel(page).evaluate((aside) => {
      const bars = [...aside.querySelectorAll('[data-variant="band"] h2')].map((h) => {
        const bar = h.parentElement ?? h;
        const { top, bottom, left, width } = bar.getBoundingClientRect();
        const covered = [0.1, 0.3, 0.5, 0.7, 0.9].some((x) =>
          [top + 6, bottom - 5].some((y) => {
            const at = document.elementFromPoint(left + width * x, y);
            return at !== null && !bar.contains(at);
          })
        );
        return { top, bottom, covered, open: h.querySelector('[aria-expanded="true"]') !== null };
      });
      const list = aside.querySelector('[data-variant="band"]')?.closest('.overflow-y-auto');
      const { top, bottom } = (list ?? aside).getBoundingClientRect();
      const inView = bars.filter((bar) => bar.top >= top - 1 && bar.bottom <= bottom + 1);
      const at = bars.findIndex((bar) => bar.open);
      const focused = document.activeElement;
      const box = focused?.getBoundingClientRect();
      return {
        open: bars.flatMap((bar, i) => (bar.open ? [i] : [])),
        headingsInView: inView.length,
        headingsCovered: inView.filter((bar) => bar.covered).length,
        overlaps: bars.some((bar, i) => i > 0 && bar.top < bars[i - 1].bottom - 1),
        focus: {
          inSection: Boolean(list?.contains(focused)) && !focused?.closest('h2'),
          name: focused?.getAttribute('aria-label') ?? focused?.textContent ?? '',
          shows:
            box !== undefined &&
            box.top >= (bars[at]?.bottom ?? top) - 1 &&
            box.bottom <= Math.min(bars[at + 1]?.top ?? bottom, bottom) + 1,
        },
      };
    });
  }

  async function hiddenOnTheWay(page: Page, key: 'Tab' | 'Shift+Tab') {
    const hidden: string[] = [];
    for (let stops = 0; ; stops++) {
      await page.keyboard.press(key);
      const { focus } = await look(page);
      if (!focus.inSection) return { hidden, any: stops > 0 };
      if (!focus.shows) hidden.push(focus.name);
    }
  }

  for (const [height, showsAll] of [
    [680, true],
    // Too short for all of the headings, so they scroll with the list.
    [520, false],
  ] as const) {
    test(`shows each setting that the keyboard goes to, in a window ${height} px high`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1440, height });
      await openDesigner(page, 'one', 320);
      const expectHeadings = async (index: number): Promise<void> => {
        const { headingsInView, ...seen } = await look(page);
        expect(seen).toMatchObject({ open: [index], headingsCovered: 0, overlaps: false });
        expect(headingsInView === 6, `${headingsInView} headings in view`).toBe(showsAll);
      };
      await expectHeadings(0);
      const headings = panel(page).locator('[data-variant="band"] h2 button');
      for (const index of [2, 5, 0, 3]) {
        await headings.nth(index).click();
        await settle(page);
        await expectHeadings(index);
        await headings.nth(index).focus();
        for (const key of ['Tab', 'Shift+Tab'] as const) {
          expect(await hiddenOnTheWay(page, key), `${key} in ${index}`).toEqual({
            hidden: [],
            any: true,
          });
        }
      }
    });
  }

  test('keeps the clicks on a heading that the compartment grid scrolls under', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 680 });
    await openDesigner(page, 'one', 320);
    await panel(page).locator('[data-variant="band"] h2 button').nth(2).click();
    for (const more of ['Increase Columns', 'Increase Rows']) {
      await panel(page).getByRole('button', { name: more }).click();
    }
    await settle(page);
    const grid = panel(page).getByRole('application');
    const list = panel(page)
      .locator('.overflow-y-auto')
      .filter({ has: page.getByRole('application') });
    const { y, height } = (await grid.boundingBox()) ?? { y: 0, height: 0 };
    const from = await list.evaluate((el) => el.getBoundingClientRect().top);
    const covered: number[] = [];
    for (let top = y - from - 120; top < y - from + height; top += 6) {
      await list.evaluate((el, to) => {
        el.scrollTop = to;
      }, top);
      const { headingsCovered } = await look(page);
      if (headingsCovered > 0) covered.push(Math.round(top));
    }
    expect(covered).toEqual([]);
  });
});

function expectKnownFaults(prefix: string, found: ReadonlySet<string>): void {
  const known = KNOWN_LAYOUT_FAULTS.filter((fault) => fault.startsWith(`${prefix} `));
  expect({
    unexpected: [...found].filter((fault) => !known.includes(fault)).sort(),
    fixedButStillListed: known.filter((fault) => !found.has(fault)),
  }).toEqual({ unexpected: [], fixedButStillListed: [] });
}

const BASEPLATE_PANEL_WIDTH_KEY = 'gridfinity-baseplate-panel-width';
const BASEPLATE_WIDTHS = [288, 420] as const;

function baseplatePanel(page: Page): Locator {
  return page.locator('aside', { has: page.locator('[data-help-target="bp-reset"]') });
}

async function openBaseplate(page: Page, width: number): Promise<void> {
  await seedStorage(page, [[BASEPLATE_PANEL_WIDTH_KEY, String(width)]]);
  await page.goto('/baseplate');
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await expect(
    baseplatePanel(page).getByRole('spinbutton', { name: 'Width (u)', exact: true })
  ).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  await expect
    .poll(async () => Math.round((await baseplatePanel(page).boundingBox())?.width ?? 0), {
      timeout: 15_000,
    })
    .toBe(width);
}

async function expandGroups(root: Locator, page: Page): Promise<void> {
  for (let pass = 0; pass < 4; pass++) {
    const opened = await root.evaluate((aside) => {
      const closed = [
        ...aside.querySelectorAll('button[aria-expanded="false"][aria-controls]'),
      ].filter((button) => {
        const id = button.getAttribute('aria-controls');
        return id !== null && document.getElementById(id)?.getAttribute('role') === 'region';
      }) as HTMLButtonElement[];
      for (const button of closed) button.click();
      return closed.length;
    });
    if (opened === 0) return;
    await page.waitForTimeout(300);
  }
}

const ACTION_TIMEOUT_MS = 15_000;

async function setGridSize(root: Locator, name: string, value: number): Promise<void> {
  const field = root.getByRole('spinbutton', { name, exact: true });
  await field.fill(String(value), { timeout: ACTION_TIMEOUT_MS });
  await field.press('Enter', { timeout: ACTION_TIMEOUT_MS });
}

async function selectPrusa(root: Locator): Promise<void> {
  await test.step('select Prusa MK4S', async () => {
    const picker = root.locator('#bp-printerPreset');
    await picker.fill('MK4S', { timeout: ACTION_TIMEOUT_MS });
    // The listbox is portaled outside the panel.
    await root
      .page()
      .getByRole('option', { name: /^Prusa MK4S/ })
      .click({ timeout: ACTION_TIMEOUT_MS });
    await expect(picker).toHaveValue('Prusa MK4S', { timeout: ACTION_TIMEOUT_MS });
  });
}

async function measureState(
  root: Locator,
  page: Page,
  prefix: string,
  state: string,
  found: Set<string>
): Promise<void> {
  await test.step(`measure ${state}`, async () => {
    await expandGroups(root, page);
    await settle(page);
    for (const fault of await measureFaults(root, prefix, state)) found.add(fault);
  });
}

test.describe('Baseplate panel layout', () => {
  for (const width of BASEPLATE_WIDTHS) {
    test(`baseplate panel at ${width} px`, async ({ page }) => {
      test.setTimeout(120_000);
      const prefix = `baseplate@${width}`;
      await test.step('open /baseplate', () => openBaseplate(page, width));
      const root = baseplatePanel(page);
      const found = new Set<string>();

      await measureState(root, page, prefix, 'all groups', found);
      await selectPrusa(root);
      await measureState(root, page, prefix, 'Prusa MK4S', found);

      expectKnownFaults(prefix, found);
    });

    test(`baseplate custom split at ${width} px`, async ({ page }) => {
      test.setTimeout(120_000);
      const prefix = `baseplate-split@${width}`;
      await test.step('open /baseplate', () => openBaseplate(page, width));
      const root = baseplatePanel(page);
      const found = new Set<string>();

      await selectPrusa(root);
      await test.step('make a plate wider than the bed', async () => {
        const sync = root.getByRole('switch', { name: 'Sync with layout', exact: true });
        await sync.click({ timeout: ACTION_TIMEOUT_MS });
        await expect(sync).toHaveAttribute('aria-checked', 'false', {
          timeout: ACTION_TIMEOUT_MS,
        });
        await expect(root.getByRole('spinbutton', { name: 'Width (u)', exact: true })).toBeEnabled({
          timeout: ACTION_TIMEOUT_MS,
        });
        await setGridSize(root, 'Width (u)', 7);
        await setGridSize(root, 'Depth (u)', 4);
      });
      await test.step('draw a custom split', async () => {
        const seam = root
          .getByRole('button', { name: /^Vertical split at column/, pressed: false })
          .first();
        await expect(seam).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
        await seam.click({ timeout: ACTION_TIMEOUT_MS });
        await expect(
          root.getByRole('button', { name: 'Reset to automatic', exact: true })
        ).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
      });
      await measureState(root, page, prefix, 'custom split', found);

      expectKnownFaults(prefix, found);
    });
  }
});

// A classic (non-overlay) scrollbar, as on Windows, takes this much of a panel.
const SCROLLBAR_PX = 15;

async function expectSizeEditorFits(page: Page, editor: Locator, fields: number): Promise<void> {
  // `settle` presses Escape, which closes this editor.
  await page.waitForTimeout(300);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  await expect(editor.getByRole('spinbutton')).toHaveCount(fields);
  await expect(editor.getByRole('radio')).toHaveCount(3);

  const layout = await editor.evaluate((group) => {
    const row = group.parentElement?.getBoundingClientRect();
    if (!row) throw new Error('the size editor has no row');
    const tops = (selector: string): number =>
      new Set(
        [...group.querySelectorAll(selector)].map((el) =>
          Math.round(el.getBoundingClientRect().top)
        )
      ).size;
    const boxes = [...group.querySelectorAll('input, [role="radio"]')].map((el) =>
      el.getBoundingClientRect()
    );
    const spill = Math.max(...boxes.flatMap((box) => [row.left - box.left, box.right - row.right]));
    return {
      fieldRows: tops('input'),
      unitRows: tops('[role="radio"]'),
      spill: Math.max(0, Math.round(spill)),
    };
  });
  expect(layout).toEqual({ fieldRows: 1, unitRows: 1, spill: 0 });
}

test.describe('Size editor layout', () => {
  for (const inset of [0, SCROLLBAR_PX]) {
    test(`baseplate dimensions edit opens without a render loop, ${inset} px scrollbar`, async ({
      page,
    }) => {
      await openBaseplate(page, BASEPLATE_WIDTHS[0]);
      const root = baseplatePanel(page);
      await root.evaluate((aside, px) => {
        aside.style.paddingRight = `${px}px`;
      }, inset);
      await root.getByRole('button', { name: /^Edit baseplate dimensions / }).click();
      await expectSizeEditorFits(
        page,
        root.getByRole('group', { name: 'Edit baseplate dimensions', exact: true }),
        2
      );
    });

    test(`measured drawer edit opens without a render loop, ${inset} px scrollbar`, async ({
      page,
    }) => {
      await page.goto('/');
      await waitForAppReady(page);
      const sidebar = getSidebar(page);
      await sidebar.evaluate((aside, px) => {
        aside.style.paddingRight = `${px}px`;
      }, inset);
      await sidebar.getByRole('button', { name: /measured size/ }).click();
      await expectSizeEditorFits(
        page,
        sidebar.getByRole('group', { name: 'Edit measured drawer dimensions', exact: true }),
        3
      );

      // A saved size adds a clear button to the row.
      const measuredWidth = sidebar.getByRole('spinbutton', { name: /^Measured width/ });
      await measuredWidth.fill('430');
      await measuredWidth.press('Enter');
      await expect(sidebar.getByRole('button', { name: 'Clear measurement' })).toBeVisible();
      await sidebar.getByRole('button', { name: /^Edit measured drawer dimensions / }).click();
      await expectSizeEditorFits(
        page,
        sidebar.getByRole('group', { name: 'Edit measured drawer dimensions', exact: true }),
        3
      );
    });
  }
});

// Cutout editor: half of a 1920 px window, the default split.
const EDITOR_WINDOW = { width: 1920, height: 1000 };

interface EditorEntry {
  interior: RegExp;
  open: RegExp;
}

const ENGLISH_ENTRY: EditorEntry = { interior: /custom cutouts/i, open: /cut editor draw/i };

function editorBar(page: Page): Locator {
  return page.locator('[data-cutout-editor] > div').first();
}

async function openCutoutEditor(page: Page, entry: EditorEntry): Promise<void> {
  await seedStorage(page, [['gridfinity-cutout-quickstart-seen', 'true']]);
  await page.goto('/designer');
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 120_000 });
  await page.getByRole('radio', { name: entry.interior }).click();
  await page.getByRole('button', { name: entry.open }).click();
}

async function settledBoard(page: Page): Promise<{ x: number; y: number }> {
  const canvas = page.locator('[data-cutout-editor] canvas').first();
  const measure = () =>
    canvas.evaluate((el) => {
      const column = el.closest('.overflow-hidden')?.getBoundingClientRect();
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        center: { x: x + width / 2, y: y + height / 2 },
        gap: Math.hypot(width - (column?.width ?? 0), height - (column?.height ?? 0)),
      };
    });
  let board = await measure();
  await expect.poll(async () => (board = await measure()).gap, { timeout: 60_000 }).toBeLessThan(1);
  return board.center;
}

async function drawShape(page: Page): Promise<void> {
  // The rectangle tool is on when an empty board opens. A canvas is 300 px wide
  // until its first resize.
  const board = page.locator('[data-cutout-editor] canvas').first();
  await expect
    .poll(async () => (await board.boundingBox())?.width ?? 0, { timeout: 60_000 })
    .toBeGreaterThan(300);
  const center = await settledBoard(page);
  await page.mouse.move(center.x - 40, center.y - 30);
  await page.mouse.down();
  await page.mouse.move(center.x + 40, center.y + 30, { steps: 10 });
  await page.mouse.up();
}

async function openEditorWithTwoShapes(page: Page): Promise<void> {
  await openCutoutEditor(page, ENGLISH_ENTRY);
  await drawShape(page);
  await page.keyboard.press('ControlOrMeta+d');
  await page.keyboard.press('ControlOrMeta+a');
}

function shapeRows(page: Page): Locator {
  return page.locator('[data-cutout-editor] [data-shape-row]');
}

async function openEditorWithOneOfTwoCircles(page: Page, entry: EditorEntry): Promise<number> {
  await openCutoutEditor(page, entry);
  await expect(editorBar(page)).toBeVisible();
  const emptyBarHeight = (await editorBar(page).boundingBox())?.height ?? 0;
  await page.keyboard.press('c');
  await drawShape(page);
  await expect(shapeRows(page)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+d');
  await expect(shapeRows(page)).toHaveCount(2);
  const board = await page.locator('[data-cutout-editor] canvas').first().boundingBox();
  if (!board) throw new Error('the cutout board has no box');
  await page.mouse.move(board.x + 60, board.y + board.height - 60, { steps: 5 });
  await expect(page.locator('[data-cutout-editor]').getByText(/^X: /)).toBeAttached();
  return emptyBarHeight;
}

async function overlapsInBar(bar: Locator): Promise<string[]> {
  return bar.evaluate((root) => {
    const parts = [...root.querySelectorAll('button, span')]
      .filter((el) => el.tagName === 'BUTTON' || !el.closest('button'))
      .map((el) => ({
        el,
        name: el.getAttribute('aria-label') ?? el.textContent ?? '',
        box: el.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width > 1 && box.height > 1);
    const outer = root.getBoundingClientRect();
    const faults = parts
      .filter(({ box }) => box.left < outer.left || box.right > outer.right)
      .map(({ name }) => `${name} leaves the bar`);
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) {
        if (a.el.contains(b.el)) continue;
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 0.5 && down > 0.5) faults.push(`${a.name} covers ${b.name}`);
      }
    });
    return faults;
  });
}

test.describe('Cutout editor toolbar layout', () => {
  test.use({ viewport: EDITOR_WINDOW });

  test('keeps one row and separate groups, for loose shapes and for a group', async ({ page }) => {
    test.setTimeout(180_000);
    await openEditorWithTwoShapes(page);
    const toolbar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
    const button = (name: string) => toolbar.getByRole('button', { name, exact: true });

    const expectOneRow = async () => {
      const layout = await toolbar.evaluate((bar) => {
        const boxes = [...bar.querySelectorAll('button')].map((el) => el.getBoundingClientRect());
        const firstBottom = boxes[0]?.bottom ?? 0;
        return { width: bar.clientWidth, wrapped: boxes.some((box) => box.top >= firstBottom) };
      });
      expect(layout).toEqual({ width: EDITOR_WINDOW.width / 2, wrapped: false });

      const order = await button('Send to back').boundingBox();
      const center = await button('Center in bin').boundingBox();
      if (!order || !center) throw new Error('a toolbar button has no box');
      // Buttons of one group are 2 px apart.
      expect(center.x - (order.x + order.width)).toBeGreaterThan(8);
    };

    await expect(button('Group')).toBeVisible();
    await expectOneRow();

    await page.keyboard.press('ControlOrMeta+g');
    await expect(button('Ungroup')).toBeVisible();
    await expectOneRow();
  });
});

const BAR_LANGUAGES = [
  {
    locale: 'en-US',
    entry: ENGLISH_ENTRY,
    actions: [
      'Undo (Ctrl+Z)',
      'Redo (Ctrl+Shift+Z)',
      'Duplicate',
      'Delete',
      'Clear all',
      'Scan a tool',
      'Zoom out',
      'Fit to view',
      'Zoom in',
      'Show help',
      'Done',
    ],
  },
  {
    locale: 'de-DE',
    entry: { interior: /individuelle ausschnitte/i, open: /schnitt-editor formen/i },
    actions: [
      'Rückgängig (Strg+Z)',
      'Wiederholen (Strg+Umschalt+Z)',
      'Duplizieren',
      'Löschen',
      'Alle löschen',
      'Werkzeug scannen',
      'Verkleinern',
      'Einpassen',
      'Vergrößern',
      'Hilfe anzeigen',
      'Fertig',
    ],
  },
  {
    locale: 'ka-GE',
    entry: { interior: /მორგებული ამონაჭრები/, open: /ჭრის რედაქტორი დახაზეთ/ },
    actions: [
      'გაუქმება (Ctrl+Z)',
      'გამეორება (Ctrl+Shift+Z)',
      'დუბლირება',
      'წაშლა',
      'ყველაფრის გასუფთავება',
      'ხელსაწყოს სკანირება',
      'მასშტაბის შემცირება',
      'ხედში ჩატევა',
      'მასშტაბის გაზრდა',
      'დახმარების ჩვენება',
      'დასრულება',
    ],
  },
] as const;

for (const { locale, entry, actions } of BAR_LANGUAGES) {
  test.describe(`Cutout editor bar layout, ${locale}`, () => {
    test.use({ locale, viewport: { width: 1440, height: 900 } });

    test('keeps every action apart and named at half of a narrow window', async ({ page }) => {
      test.setTimeout(180_000);
      const emptyBarHeight = await openEditorWithOneOfTwoCircles(page, entry);
      const bar = editorBar(page);
      for (const width of [1440, 1344, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(async () => (await bar.boundingBox())?.width).toBe(width / 2);
        for (const name of actions) {
          await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
        }
        expect(await overlapsInBar(bar), `${width} px window`).toEqual([]);
        expect((await bar.boundingBox())?.height).toBe(emptyBarHeight);
      }
    });

    test('keeps the path of an open group readable in a narrow window', async ({ page }) => {
      test.setTimeout(180_000);
      await openEditorWithOneOfTwoCircles(page, entry);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+g');
      const groupRow = shapeRows(page).filter({ has: page.locator('[aria-expanded]') });
      await expect(groupRow).toHaveCount(1);
      const bar = editorBar(page);
      const path = bar.getByRole('navigation');
      await expect(async () => {
        const center = await settledBoard(page);
        await page.mouse.dblclick(center.x + 10, center.y + 8);
        await expect(path).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      expect(await overlapsInBar(bar)).toEqual([]);
      const steps = await path.evaluate((nav) =>
        [...nav.querySelectorAll('button')].map((step) => ({
          wraps: step.scrollHeight > step.clientHeight,
          readable: step.clientWidth >= 40,
        }))
      );
      expect(steps).toEqual([
        { wraps: false, readable: true },
        { wraps: false, readable: true },
      ]);
    });
  });
}

test.describe('Cutout editor bar layout, wide', () => {
  test.use({ viewport: EDITOR_WINDOW });

  test('shows the texts and the position at half of a 1920 px window', async ({ page }) => {
    test.setTimeout(180_000);
    await openEditorWithOneOfTwoCircles(page, ENGLISH_ENTRY);
    const bar = editorBar(page);
    for (const text of [/^X: /, 'Duplicate', 'Delete', 'Clear all', 'Scan a tool']) {
      await expect(bar.getByText(text, { exact: true })).toBeVisible();
    }
    expect(await overlapsInBar(bar)).toEqual([]);
  });
});
