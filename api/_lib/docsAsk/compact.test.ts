import { describe, expect, it } from 'vitest';
import { appReadMyLayoutData, readMyLayoutData } from '../agent/index.js';
import type { MyLayoutData } from '../agent/index.js';
import { CLIENT_TOOLS } from './clientTools.js';
import type { ClientResult } from './clientTools.js';
import {
  compactImages,
  compactServerResult,
  compactTurn,
  PAGE_NOTE,
  withoutThinking,
} from './compact.js';
import type { AskCorpus } from './corpus.js';
import { checkChain, rebuildMessages, turnSignature } from './history.js';
import type { StoredTurn } from './history.js';
import { requestTokens } from './size.js';
import { createToolRunner, toolDefinitions } from './tools.js';

const PAGE = [
  '# Work in layers {#layers}',
  'Layers stack bins in one drawer. '.repeat(60),
  '## Add a layer {#add-a-layer}',
  'Click the plus button. '.repeat(40),
  '## Move a bin to another layer {#move}',
  'Drag it. '.repeat(40),
].join('\n\n');

const corpus: AskCorpus = {
  version: 'test',
  map: 'map',
  pages: {
    '/layouts/layers': {
      group: 'Layouts',
      title: 'Work in layers',
      url: 'https://gridfinitylayouttool.com/docs/layouts/layers',
      markdown: PAGE,
      labels: [],
    },
  },
};
const run = createToolRunner(corpus, () => ({}), {}, 'https://gridfinitylayouttool.com');
const KEY = 'test-key';
const SESSION = 'abc12345-tab';

function layout(bins: number): MyLayoutData {
  return {
    name: 'Workbench drawer',
    modified: '2026-11-29',
    grid: { width: 10, depth: 8, height: 9 },
    pitchMm: { x: 42, y: 42, height: 7 },
    shaped: false,
    printBedMm: { width: 256, depth: 256 },
    magnets: true,
    layers: [{ id: 'layer-1', name: 'Layer 1', height: 9, bins }],
    categories: [{ id: 'cat-1', name: 'Screws' }],
    freeCells: 12,
    bins: Array.from({ length: bins }, (_, i) => ({
      id: `bin-${i}`,
      label: `M${i} screws`,
      layer: 1,
      x: i % 10,
      y: Math.floor(i / 10),
      width: 1,
      depth: 1,
      height: 3,
      category: 'Screws',
      items: ['Pan head, black oxide', 'Countersunk, stainless', 'Socket cap, zinc'],
      moreItems: 2,
    })),
    moreBins: 0,
    stashed: [],
    moreStashed: 0,
  };
}

const thinking = (text: string) => ({ type: 'thinking', thinking: text, signature: `sig-${text}` });
const read = (id: string) => ({ type: 'tool_use', id, name: 'read_my_layout', input: {} });
const readPage = {
  type: 'tool_use',
  id: 'toolu_p',
  name: 'read_page',
  input: { link: '/layouts/layers' },
};
const answer = (text: string) => ({ type: 'text', text });

describe('compactServerResult', () => {
  it('keeps only the outline of a page, and says to read it again', () => {
    const full = run('read_page', { link: '/layouts/layers' }, 'en').content;
    const compact = compactServerResult('read_page', full);
    expect(compact.length).toBeLessThan(full.length / 4);
    expect(compact).toContain('# Work in layers {#layers}');
    expect(compact).toContain('## Add a layer {#add-a-layer}');
    expect(compact).not.toContain('Click the plus button.');
    expect(compact).toContain('## Move a bin to another layer {#move}');
    expect(compact).toMatch(/read_page/);
    expect(compact).toContain('the answer there used its text');
    expect(compact).toContain('a fact of that answer is not wrong because it is missing here');
    expect(compact).toContain(
      'Call read_page again for the text, also before you correct that answer.'
    );
  });

  it('keeps a page of at most 1500 characters whole, with no note', () => {
    const heading = '# Short page {#short}\n\n';
    const page = heading.padEnd(1500, 'x');
    expect(compactServerResult('read_page', page)).toBe(page);
    expect(compactServerResult('read_page', `${page}x`)).toBe(
      `${PAGE_NOTE}\n# Short page {#short}`
    );
  });

  it('keeps each search hit and its link, without the snippets', () => {
    const hits = Array.from(
      { length: 6 },
      (_, i) =>
        `${i + 1}. Work in layers › Add a layer (/layouts/layers, https://x.test/layers#a${i})\n   ${'snippet text '.repeat(30)}`
    ).join('\n');
    const compact = compactServerResult('search_docs', hits);
    expect(compact).toContain(
      '6. Work in layers › Add a layer (/layouts/layers, https://x.test/layers#a5)'
    );
    expect(compact).not.toContain('snippet text');
  });

  it('keeps the results of calculators and plans word for word', () => {
    const long = 'Placed 60 bins: '.repeat(500);
    for (const name of [
      'plan_layout',
      'drawer_fit',
      'split_plan',
      'bin_size_for',
      'print_estimate',
      'printer_bed',
    ])
      expect(compactServerResult(name, long)).toBe(long);
    expect(compactServerResult('search_docs', 'No section matches.')).toBe('No section matches.');
  });

  it('cuts a large result of a tool that it does not know, with a note', () => {
    const compact = compactServerResult('future_tool', 'y'.repeat(20_000));
    expect(compact.length).toBeLessThan(5_000);
    expect(compact).toMatch(/left out/);
  });
});

describe('compactImages', () => {
  it('turns an image anywhere in the data into a note that names it and keeps its outlines', () => {
    const data = {
      photos: [
        {
          type: 'image',
          name: 'drawer.jpg',
          source: { type: 'base64', media_type: 'image/jpeg', data: 'A'.repeat(50_000) },
          outlines: [
            {
              label: 'Pliers',
              points: [
                [0, 0],
                [10, 0],
                [10, 4],
              ],
            },
          ],
        },
      ],
      note: 'kept',
    };
    const compact = compactImages(data) as { photos: Record<string, unknown>[]; note: string };
    expect(compact.note).toBe('kept');
    expect(compact.photos[0]).toEqual({
      type: 'image_note',
      name: 'drawer.jpg',
      note: 'An image, drawer.jpg, was here. It is left out of this earlier turn.',
      outlines: [
        {
          label: 'Pliers',
          points: [
            [0, 0],
            [10, 0],
            [10, 4],
          ],
        },
      ],
    });
    expect(JSON.stringify(compact).length).toBeLessThan(400);
  });

  it('leaves data without images as it is', () => {
    const data = { layout: layout(2) };
    expect(compactImages(data)).toEqual(data);
  });
});

describe('compactTurn', () => {
  const big: ClientResult = { callId: 'toolu_1', status: 'shared', data: { layout: layout(80) } };
  const small: ClientResult = { callId: 'toolu_1', status: 'shared', data: { layout: layout(4) } };

  it('trims a large layout read to its bins, ids and sizes, and drops the thinking after it', () => {
    const messages = [
      [thinking('a'), read('toolu_1')],
      [thinking('b'), answer('Bin bin-7 holds M7 screws.')],
    ];
    const compact = compactTurn({ locale: 'en', messages, results: [big] }, run);
    const data = compact.results?.[0];
    expect(data?.status).toBe('shared');
    const kept = (data as { data: { layout: MyLayoutData } }).data.layout;
    expect(kept.bins).toHaveLength(80);
    expect(kept.bins[7]).toMatchObject({
      id: 'bin-7',
      label: 'M7 screws',
      width: 1,
      depth: 1,
      items: [],
      moreItems: 5,
    });
    // The first message came before the trimmed result, so its thinking still fits its prefix.
    expect(compact.messages).toEqual([
      [thinking('a'), read('toolu_1')],
      [answer('Bin bin-7 holds M7 screws.')],
    ]);
  });

  it('keeps the preview mark of a trimmed layout read', () => {
    const shown: ClientResult = {
      callId: 'toolu_1',
      status: 'shared',
      data: { layout: layout(80), preview: true },
    };
    const messages = [[read('toolu_1')], [answer('A plan.')]];
    const compact = compactTurn({ locale: 'en', messages, results: [shown] }, run);
    const data = readMyLayoutData.parse((compact.results?.[0] as { data: unknown }).data);
    expect(data.layout?.bins[0].items).toEqual([]);
    expect(data.preview).toBe(true);
  });

  it("keeps the editor's screen of a trimmed layout read", () => {
    const screen = {
      findings: [{ code: 'binsInStash', severity: 'warning', count: 1, names: ['Case'] }],
    };
    const shown: ClientResult = {
      callId: 'toolu_1',
      status: 'shared',
      data: { layout: layout(80), screen },
    };
    const messages = [[read('toolu_1')], [answer('One bin waits.')]];
    const compact = compactTurn({ locale: 'en', messages, results: [shown] }, run);
    const data = appReadMyLayoutData.parse((compact.results?.[0] as { data: unknown }).data);
    expect(data.layout?.bins[0].items).toEqual([]);
    expect(data.screen).toEqual(screen);
  });

  it('keeps a trimmed layout read valid at the largest item count', () => {
    const full = layout(80);
    const crowded = {
      ...full,
      bins: full.bins.map((bin) => ({ ...bin, moreItems: 100_000 })),
    };
    const result: ClientResult = { callId: 'toolu_1', status: 'shared', data: { layout: crowded } };
    const messages = [[read('toolu_1')], [answer('Crowded.')]];
    const compact = compactTurn({ locale: 'en', messages, results: [result] }, run);
    const data = (compact.results?.[0] as { data: unknown }).data;
    expect(readMyLayoutData.safeParse(data).success).toBe(true);
  });

  it('keeps a small turn word for word, its thinking too', () => {
    const messages = [
      [thinking('a'), read('toolu_1')],
      [thinking('b'), answer('Four bins.')],
    ];
    expect(compactTurn({ locale: 'en', messages, results: [small] }, run)).toEqual({
      messages,
      results: [small],
      compact: true,
    });
  });

  it('drops the thinking after a page read, whose text the compact copy leaves out', () => {
    const messages = [
      [thinking('a'), readPage],
      [thinking('b'), answer('Layers stack bins.')],
    ];
    expect(compactTurn({ locale: 'en', messages }, run).messages).toEqual([
      [thinking('a'), readPage],
      [answer('Layers stack bins.')],
    ]);
  });

  it('drops every thinking block for a turn that a summary now comes before', () => {
    expect(
      withoutThinking([
        [thinking('a'), readPage],
        [{ type: 'redacted_thinking', data: 'x' }, answer('Hi.')],
      ])
    ).toEqual([[readPage], [answer('Hi.')]]);
  });
});

function signedCompact(i: number, previous: string): StoredTurn {
  const fields = {
    question: `Question ${i}: where do my M${i} screws go?`,
    page: 'app/layout',
    locale: 'en',
    ...compactTurn(
      {
        locale: 'en',
        messages: [
          [thinking(`t${i}`), read(`toolu_${i}`), readPage],
          [thinking(`u${i}`), answer(`Bin bin-${i} holds them.`)],
        ],
        results: [{ callId: `toolu_${i}`, status: 'shared', data: { layout: layout(80) } }],
      },
      run
    ),
  };
  return {
    ...fields,
    v: 2,
    signature: turnSignature(KEY, { ...fields, v: 2 }, previous),
  } as StoredTurn;
}

function longChat(count: number): StoredTurn[] {
  const turns: StoredTurn[] = [];
  for (let i = 0; i < count; i++) turns.push(signedCompact(i, turns.at(-1)?.signature ?? SESSION));
  return turns;
}

describe('an earlier turn that opened some sections of a page', () => {
  const link = '/layouts/layers';
  const long = {
    ...corpus,
    pages: { [link]: { ...corpus.pages[link], markdown: `${PAGE}\n\n${'More. '.repeat(400)}` } },
  } as AskCorpus;
  const app = createToolRunner(long, () => ({}), {}, 'https://x.test', 'app');
  const results = (input: object, compact: boolean): unknown[] => {
    const messages = [[{ ...readPage, input }], [answer('Click plus.')]];
    const turn = { question: 'q', page: null, locale: 'en', messages } as unknown as StoredTurn;
    const stored = (compact ? { ...turn, ...compactTurn(turn, app) } : turn) as StoredTurn;
    return rebuildMessages(
      long,
      [stored],
      app,
      () => 'en',
      () => true,
      CLIENT_TOOLS,
      'app'
    ).flatMap(({ content }) =>
      Array.isArray(content)
        ? content.flatMap((block) => (block.type === 'tool_result' ? [block.content] : []))
        : []
    );
  };

  it('keeps the headings of the full page, as a full read does', () => {
    const [part] = results({ link, sections: ['#move'] }, true);
    expect(part).toContain('## Add a layer {#add-a-layer}');
    expect(part).not.toContain('Drag it.');
    expect([part]).toEqual(results({ link }, true));
  });

  it('runs each call one time more only for the full page of a call with sections', () => {
    const runs = (name: string, input: object): number => {
      let count = 0;
      const messages = [[{ type: 'tool_use', id: 'toolu_1', name, input }], [answer('Done.')]];
      compactTurn({ locale: 'en', messages }, (...call) => {
        count += 1;
        return app(...call);
      });
      return count;
    };
    expect(runs('plan_layout', { grid: { width: 4, depth: 4 }, bins: [] })).toBe(1);
    expect(runs('read_page', { link })).toBe(1);
    expect(runs('read_page', { link, sections: ['#move'] })).toBe(2);
  });

  it('rebuilds a call from before sections to the full page', () => {
    expect(results({ link }, false)).toEqual([long.pages[link]?.markdown]);
    expect(results({ link, sections: ['#move'] }, false)[0]).toContain('Sections left out: #add-a');
  });
});

describe('a long chat of compact turns', () => {
  const turns = longChat(30);
  const tools = toolDefinitions(corpus);
  const rebuilt = rebuildMessages(
    corpus,
    turns,
    run,
    () => 'en',
    () => true,
    CLIENT_TOOLS,
    'app'
  );

  it('verifies as one chain', () => {
    expect(checkChain(KEY, SESSION, undefined, turns)).toMatchObject({ dropped: 0 });
  });

  it('still holds the facts of its first turn: the bin ids, labels and sizes', () => {
    const text = JSON.stringify(rebuilt);
    expect(text).toContain('Question 0: where do my M0 screws go?');
    expect(text).toContain('\\"M79 screws\\" (id \\"bin-79\\"): 1 x 1 at 9,7, 3u, layer 1');
    expect(text).toContain('Bin bin-0 holds them.');
  });

  it('stays smaller than the same chat without compaction', () => {
    const full = turns.map((turn) => ({
      ...turn,
      compact: undefined,
      results: [
        {
          callId: `toolu_${turns.indexOf(turn)}`,
          status: 'shared' as const,
          data: { layout: layout(80) },
        },
      ],
    }));
    const fullMessages = rebuildMessages(
      corpus,
      full,
      run,
      () => 'en',
      () => true,
      CLIENT_TOOLS,
      'app'
    );
    // The system prompt and the tools are the same in both, and grow with each tool.
    const tools0 = requestTokens(corpus, 'app', tools, []);
    const contexts = fullMessages.filter((message) => (message.role as string) === 'system');
    expect(rebuilt.filter((message) => (message.role as string) === 'system')).toEqual(contexts);
    const fixed = requestTokens(corpus, 'app', tools, contexts);
    expect(contexts).toHaveLength(turns.length);
    expect(fixed).toBeGreaterThan(tools0);
    expect(requestTokens(corpus, 'app', tools, rebuilt) - fixed).toBeLessThan(
      (requestTokens(corpus, 'app', tools, fullMessages) - fixed) * 0.7
    );
  });

  it('sends a smaller body than the same chat without compaction', () => {
    const full = turns.map((turn, i) => ({
      ...turn,
      results: [{ callId: `toolu_${i}`, status: 'shared', data: { layout: layout(80) } }],
    }));
    expect(Buffer.byteLength(JSON.stringify(turns))).toBeLessThan(
      Buffer.byteLength(JSON.stringify(full)) * 0.8
    );
  });
});
