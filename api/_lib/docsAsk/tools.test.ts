import { describe, expect, it } from 'vitest';
import { MARGIN_NOTE } from '../agent/index.js';
import type { AskCorpus, AskLabels } from './corpus.js';
import { OPEN_DRAWER_HINT, createToolRunner, toolDefinitions } from './tools.js';

const corpus: AskCorpus = {
  version: 'test',
  map: 'map',
  pages: {
    '/baseplates/splitting': {
      group: 'Baseplates',
      title: 'Split for your print bed',
      url: 'https://gridfinitylayouttool.com/docs/baseplates/splitting',
      markdown:
        '# Split for your print bed {#split}\n\nClick [[ui:Split plate]].\n\n## Lock the pieces {#lock-the-pieces}\n\nConnector keys hold the pieces.',
      labels: ['baseplate.split'],
    },
  },
};
const english: AskLabels = { 'baseplate.split': 'Split plate' };
const german: AskLabels = { 'baseplate.split': 'Platte teilen' };
const run = createToolRunner(
  corpus,
  (locale) => (locale === 'de' ? german : english),
  english,
  'https://gridfinitylayouttool.com'
);

describe('toolDefinitions', () => {
  it('lets read_page take only the links in the corpus', () => {
    const [readPage] = toolDefinitions(corpus);
    expect(readPage).toMatchObject({
      name: 'read_page',
      input_schema: { properties: { link: { enum: ['/baseplates/splitting'] } } },
    });
  });
});

describe('plan_layout', () => {
  it('gives see_preview its named views at the app door only', () => {
    const look = (door: 'docs' | 'app') =>
      toolDefinitions(corpus, true, door).find(
        (tool) => 'name' in tool && tool.name === 'see_preview'
      ) as { input_schema: { properties: { view: { enum: string[] } } } } | undefined;
    expect(look('app')?.input_schema.properties.view.enum).toEqual([
      'top',
      'front',
      'side',
      'iso',
      'underside',
    ]);
    expect(look('docs')).toBeUndefined();
  });

  it('lists see_layout, with no input, at the app door only', () => {
    const grid = (door: 'docs' | 'app') =>
      toolDefinitions(corpus, true, door).find(
        (tool) => 'name' in tool && tool.name === 'see_layout'
      ) as { input_schema: { properties?: object } } | undefined;
    expect(grid('app')?.input_schema.properties ?? {}).toEqual({});
    expect(grid('docs')).toBeUndefined();
  });

  it('lists see_photo, with no input, at the app door only, and says what it is not for', () => {
    const look = (door: 'docs' | 'app') =>
      toolDefinitions(corpus, true, door).find(
        (tool) => 'name' in tool && tool.name === 'see_photo'
      ) as { description: string; input_schema: { properties?: object } } | undefined;
    expect(look('app')?.input_schema.properties ?? {}).toEqual({});
    expect(look('app')?.description).toContain('Do not call it when the photo came with this');
    expect(look('docs')).toBeUndefined();
  });

  // Only the app door reads designs, so only its plan bins can name one.
  it('takes a design on a plan bin at the app door only', () => {
    const binFields = (door: 'docs' | 'app'): string[] => {
      const plan = toolDefinitions(corpus, true, door).find(
        (tool) => 'name' in tool && tool.name === 'plan_layout'
      );
      const schema = (plan as { input_schema: { properties: Record<string, unknown> } })
        .input_schema.properties.bins as { items: { properties: Record<string, unknown> } };
      return Object.keys(schema.items.properties);
    };
    expect(binFields('app')).toContain('design');
    expect(binFields('docs')).not.toContain('design');
    expect(binFields('docs')).toEqual(binFields('app').filter((field) => field !== 'design'));
  });

  it('refuses a design on a plan bin at the docs door, as its schema leaves it out', () => {
    const plan = {
      grid: { width: 4, depth: 3 },
      bins: [{ label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' }],
    };
    const docs = createToolRunner(corpus, () => ({}), {}, 'https://example.test');
    const app = createToolRunner(corpus, () => ({}), {}, 'https://example.test', 'app');
    expect(docs('plan_layout', plan, 'en').isError).toBe(true);
    expect(app('plan_layout', plan, 'en').isError).toBe(false);
  });
});

describe('read_page', () => {
  it('returns the page and its step label', () => {
    const result = run('read_page', { link: '/baseplates/splitting' }, 'en');
    expect(result).toMatchObject({
      isError: false,
      label: 'Reading Baseplates › Split for your print bed',
      link: '/baseplates/splitting',
    });
    expect(result.content).toBe(corpus.pages['/baseplates/splitting']?.markdown);
  });

  it('adds the labels in the reader language after the page', () => {
    expect(run('read_page', { link: '/baseplates/splitting' }, 'de').content).toContain(
      'Labels on this page, German | English:\n- Platte teilen | Split plate'
    );
  });

  it('refuses a link that the corpus does not have', () => {
    expect(run('read_page', { link: '/nope' }, 'en').isError).toBe(true);
    expect(run('read_page', { path: '/baseplates/splitting' }, 'en').isError).toBe(true);
  });
});

describe('read_page with sections', () => {
  const link = '/baseplates/splitting';
  const filler = 'Words about the plate. '.repeat(100);
  const long: AskCorpus = {
    ...corpus,
    pages: {
      [link]: {
        group: 'Baseplates',
        title: 'Split for your print bed',
        url: 'https://gridfinitylayouttool.com/docs/baseplates/splitting',
        markdown: `# Split {#split}\n\nClick [[ui:Split plate]].\n\n## Lock {#lock}\n\nTurn on [[ui:Keys]]. ${filler}\n\n## Print {#print}\n\nSee [[ui:Export]]. ${filler}`,
        labels: ['split', 'keys', 'export'],
      },
    },
  };
  const en: AskLabels = { split: 'Split plate', keys: 'Keys', export: 'Export' };
  const de: AskLabels = { split: 'Platte teilen', keys: 'Verbinder', export: 'Exportieren' };
  const at = (door: 'docs' | 'app') =>
    createToolRunner(long, (locale) => (locale === 'de' ? de : en), en, 'https://x.test', door);
  const page = long.pages[link]?.markdown;

  it('takes sections at the app door only', () => {
    const fields = (door: 'docs' | 'app') => {
      const [tool] = toolDefinitions(long, true, door);
      return Object.keys(
        (tool as { input_schema: { properties: object } }).input_schema.properties
      );
    };
    expect(fields('app')).toEqual(['link', 'sections']);
    expect(fields('docs')).toEqual(['link']);
    expect(at('docs')('read_page', { link, sections: ['#lock'] }, 'en').isError).toBe(true);
  });

  it('opens the asked section, and names the one that it leaves out', () => {
    const { content, isError } = at('app')('read_page', { link, sections: ['#lock'] }, 'en');
    expect(isError).toBe(false);
    expect(content).toContain('## Lock {#lock}');
    expect(content).not.toContain('## Print');
    expect(content).toContain('Sections left out: #print.');
  });

  it('gives the full page without sections, and for a list that does not parse', () => {
    for (const input of [{ link }, { link, sections: [] }, { link, sections: '#lock' }])
      expect(at('app')('read_page', input, 'en').content).toBe(page);
  });

  it('lists the labels of the text that it returns, and all of them for the full page', () => {
    const part = at('app')('read_page', { link, sections: ['#lock'] }, 'de').content;
    expect(part).toContain('- Platte teilen | Split plate\n- Verbinder | Keys');
    expect(part).not.toContain('Exportieren');
    expect(at('app')('read_page', { link }, 'de').content).toBe(
      at('docs')('read_page', { link }, 'de').content
    );
  });
});

describe('search_docs', () => {
  it('lists the matching sections with their URL and anchor', () => {
    const result = run('search_docs', { query: 'connector keys' }, 'en');
    expect(result.label).toBe('Searching for “connector keys”');
    expect(result.content).toContain(
      '1. Split for your print bed › Lock the pieces (/baseplates/splitting, https://gridfinitylayouttool.com/docs/baseplates/splitting#lock-the-pieces)'
    );
  });

  it('says so when nothing matches', () => {
    expect(run('search_docs', { query: 'zebra' }, 'en').content).toBe('No section matches.');
  });
});

describe('drawer_fit', () => {
  it('reports the grids and the stacks, then asks for the drawer as a plan', () => {
    const result = run('drawer_fit', { widthMm: 400, depthMm: 300, heightMm: 80 }, 'en');
    expect(result.label).toBe('Checking a 400 × 300 × 80 mm drawer');
    expect(result.content).toBe(
      [
        'Drawer: 400 x 300 x 80 mm.',
        'Whole-unit grid: 9 x 7 units (378 x 294 mm), spare room 22 mm in width and 6 mm in depth: 11 mm on each side and 3 mm at the front and the back when the grid is centered.',
        'Half-unit grid: 9.5 x 7 units (399 x 294 mm), spare room 1 mm in width and 6 mm in depth: 0.5 mm on each side and 3 mm at the front and the back when the grid is centered. It needs Half-grid mode.',
        'Tallest bins under 80 mm with the default baseplate: one bin: 10 units (74.4 mm); stacks of 2: 5 units each (74.1 mm in all); stacks of 3: 3 units each (66.7 mm in all).',
        'With 42 mm grid units, the baseplate generator fits a plate typed at this size to the half-unit grid, centered. A plate with cut corners that follows the layout keeps the grid of the layout, and only its padding changes.',
        MARGIN_NOTE,
        OPEN_DRAWER_HINT,
      ].join('\n')
    );
    expect(result.content).not.toContain('https://');
    expect(result.link).toBeUndefined();
  });

  it('asks for the limits and the contents that the chat gave earlier, not only this message', () => {
    expect(OPEN_DRAWER_HINT).toContain(
      'A limit that the reader gave earlier in the chat comes first'
    );
    expect(OPEN_DRAWER_HINT).toContain('in this message or an earlier one');
    expect(OPEN_DRAWER_HINT).not.toContain('unless they named things to store');
    expect(OPEN_DRAWER_HINT).toContain(
      'when the largest grid that the reader allows is smaller, give grid with that size'
    );
    expect(OPEN_DRAWER_HINT).toContain('whole height units of 7 mm, rounded down');
  });

  it('converts inches', () => {
    expect(run('drawer_fit', { widthMm: 10, depthMm: 10, unit: 'in' }, 'en').content).toContain(
      'Drawer: 254 x 254 mm.'
    );
  });

  it('asks for the half-unit drawer as a plan when only half units fit', () => {
    const result = run('drawer_fit', { widthMm: 38, depthMm: 38 }, 'en');
    expect(result.isError).toBe(false);
    expect(result.content).toContain(
      'Half-unit grid: 0.5 x 0.5 units (21 x 21 mm), spare room 17 mm in width and 17 mm in depth: 8.5 mm on each side'
    );
    expect(result.content.endsWith(`\n${OPEN_DRAWER_HINT}`)).toBe(true);
  });

  it('refuses a drawer the app cannot plan, and asks for no plan', () => {
    const result = run('drawer_fit', { widthMm: 20, depthMm: 300 }, 'en');
    expect(result.isError).toBe(true);
    expect(result.content).toContain(
      'from 21 mm (0.5 unit, with Half-grid mode) to 2100 mm (50 units) on each side'
    );
    expect(result.content).not.toContain('plan_layout');
  });

  it('refuses a height that the app does not take, rather than claim nothing fits', () => {
    const result = run('drawer_fit', { widthMm: 400, depthMm: 300, heightMm: 5001 }, 'en');
    expect(result.isError).toBe(true);
    expect(result.content).toContain('from 1 mm to 5000 mm');
  });

  it('refuses input that is not numbers', () => {
    expect(run('drawer_fit', { widthMm: '400', depthMm: 300 }, 'en').isError).toBe(true);
  });
});

describe('plan_layout', () => {
  const plan = {
    title: 'Screw drawer',
    drawer: { width: 40, depth: 30, unit: 'cm' },
    bins: [
      { label: 'M3', width: 1, depth: 1, height: 3, count: 4 },
      { label: 'Hex keys', width: 3, depth: 1, height: 3 },
    ],
  };

  it('plans the drawer, names the handle, and keeps the link out of the text', () => {
    const result = run('plan_layout', plan, 'en');
    expect(result.isError).toBe(false);
    expect(result.label).toBe('Planning “Screw drawer”');
    expect(result.content).toContain(
      'Placed 5 bins: 4 x M3 (1 x 1 units, 3u); Hex keys (3 x 1 units, 3u).'
    );
    expect(result.content).toMatch(/\nPlan handle: [0-9a-f]{8}\.$/);
    expect(result.content).not.toContain('#plan=');
    expect(result.plan?.link).toMatch(/^https:\/\/gridfinitylayouttool\.com\/#plan=v4\./);
    expect(result.plan?.bins).toHaveLength(5);
  });

  it('gives the same bytes on a replay', () => {
    expect(run('plan_layout', plan, 'en')).toEqual(run('plan_layout', plan, 'en'));
  });

  it('plans the drawer alone, at the half grid that the answer picks', () => {
    const result = run(
      'plan_layout',
      { drawer: { width: 33, depth: 40, unit: 'cm' }, halfGrid: true, bins: [] },
      'en'
    );
    expect(result.isError).toBe(false);
    expect(result.content).toContain('on a 7.5 x 9.5 unit grid with half units.');
    expect(result.content).toContain('No bins: the plan opens the empty drawer.');
    expect(result.content).toMatch(/\nPlan handle: [0-9a-f]{8}\.$/);
    expect(result.plan).toMatchObject({ grid: { width: 7.5, depth: 9.5 }, bins: [] });
    expect(result.plan?.link).toMatch(/^https:\/\/gridfinitylayouttool\.com\/#plan=v4\./);
  });

  it('names the field that breaks a limit', () => {
    const result = run(
      'plan_layout',
      { ...plan, bins: [{ ...plan.bins[0], label: 'x'.repeat(30) }] },
      'en'
    );
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/^bins\.0\.label: /);
  });
});

it('refuses an unknown tool', () => {
  expect(run('delete_everything', {}, 'en').isError).toBe(true);
});

describe('calculators', () => {
  it('splits a baseplate and labels the step with its size', () => {
    const result = run(
      'split_plan',
      { grid: { width: 6, depth: 5 }, bed: { width: 18, unit: 'cm' } },
      'en'
    );
    expect(result).toMatchObject({ isError: false, label: 'Splitting a 6 × 5 baseplate' });
    expect(result.content).toContain('It splits into 4 pieces');
  });

  it('looks up a print bed in the printer list of the app', () => {
    const result = run('printer_bed', { printer: 'X2D' }, 'en');
    expect(result).toMatchObject({ isError: false, step: { key: 'printerBeds' } });
    expect(result.content).toContain('Bambu Lab X2D: 256 x 256 mm');
    expect(run('printer_bed', { printer: '' }, 'en').isError).toBe(true);
  });

  it('names the field that is wrong', () => {
    const result = run('print_estimate', { bins: [{ width: 1, depth: 1, height: 1 }] }, 'en');
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/^bins\.0\.height:/);
  });
});
