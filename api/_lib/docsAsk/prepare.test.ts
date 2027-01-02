import { describe, expect, it } from 'vitest';
import type { AskCorpus } from './corpus.js';
import type { StoredTurn } from './history.js';
import { WHOLE_DOCS_TOKENS, chatForQuick, sizeAfter, withWholeDocs } from './prepare.js';
import type { ReadyChat } from './prepare.js';
import { createToolRunner } from './tools.js';

const FACT = 'Press Ctrl+G to group the cutouts.';
const corpus: AskCorpus = {
  version: 'test',
  map: 'map',
  pages: {
    '/cutouts/arranging': {
      group: 'Cutouts',
      title: 'Arrange cutouts',
      url: 'https://x.test/docs/cutouts/arranging',
      markdown: [
        '# Arrange cutouts {#arranging}',
        'Move several cutouts at once. '.repeat(100),
        '## Group cutouts {#group-cutouts}',
        FACT,
        '## Align cutouts {#align}',
        'Line them up. '.repeat(200),
      ].join('\n\n'),
      labels: [],
    },
  },
};
const source = {
  corpus,
  english: {},
  labels: () => Promise.resolve({}),
  locale: (requested: string) => requested,
};
const run = createToolRunner(corpus, () => ({}), {}, 'https://x.test', 'app');

const read = {
  type: 'tool_use',
  id: 'toolu_p',
  name: 'read_page',
  input: { link: '/cutouts/arranging', sections: ['#group-cutouts'] },
};
const search = {
  type: 'tool_use',
  id: 'toolu_s',
  name: 'search_docs',
  input: { query: 'group cutouts' },
};
const earlier = (tokens = 1_000): StoredTurn => ({
  question: 'How do I move a row of cutouts?',
  page: 'app/designer/cutouts',
  locale: 'en',
  v: 2,
  messages: [[read, search], [{ type: 'text', text: 'Group them with Ctrl+G.' }]],
  compact: true,
  tokens,
  signature: '0'.repeat(64),
});
const chat = (turns: readonly StoredTurn[]): ReadyChat => ({
  ok: true,
  source,
  run,
  tools: [],
  history: [],
  verified: { summary: undefined, turns },
  tokens: 1_000,
  head: 'head',
  dropped: 0,
});

describe('a chat that keeps its docs whole', () => {
  it('gives the next question the section and the hits that the earlier answer read', () => {
    const whole = withWholeDocs(chat([earlier()]), 'app');
    expect(whole.wholeDocs).toBe(true);
    const results = whole.history.flatMap(({ content }) =>
      Array.isArray(content) ? content.filter((block) => block.type === 'tool_result') : []
    );
    expect(results).toMatchObject(
      [read, search].map(({ id, name, input }) => ({
        tool_use_id: id,
        content: run(name, input, 'en').content,
      }))
    );
    expect(JSON.stringify(results[0])).toContain(FACT);
  });

  it('stays as it is without room for the text, which the question counts toward', () => {
    const small = chat([earlier()]);
    expect(chatForQuick(small, 'app', 100).wholeDocs).toBe(true);
    expect(chatForQuick(small, 'app', WHOLE_DOCS_TOKENS)).toBe(small);
    const long = chat([earlier(WHOLE_DOCS_TOKENS + 1)]);
    expect(chatForQuick(long, 'app', 0)).toBe(long);
    // A resume keeps the form that its ask signed, whatever the size is now.
    expect(withWholeDocs(long, 'app').wholeDocs).toBe(true);
  });

  it('counts its next turn with the docs whole too', () => {
    const outlined = chat([]);
    const whole = withWholeDocs(outlined, 'app');
    const used = (of: ReadyChat) => sizeAfter(of, 'app', earlier(), undefined).used;
    expect(used(whole)).toBeGreaterThan(used({ ...outlined, history: whole.history }));
  });
});
