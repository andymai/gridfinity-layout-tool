import { describe, expect, it } from 'vitest';
import { signedCopy } from './copies.js';
import type { AskCorpus } from './corpus.js';
import { createToolRunner } from './tools.js';

const corpus: AskCorpus = {
  version: 'test',
  map: 'map',
  pages: {
    '/layouts/layers': {
      group: 'Layouts',
      title: 'Work in layers',
      url: 'https://gridfinitylayouttool.com/docs/layouts/layers',
      markdown: `# Work in layers {#layers}\n\n${'Layers stack bins. '.repeat(200)}`,
      labels: [],
    },
  },
};
const run = createToolRunner(corpus, () => ({}), {}, 'https://gridfinitylayouttool.com');

describe('signedCopy', () => {
  const read = {
    type: 'tool_use',
    id: 't1',
    name: 'read_page',
    input: { link: '/layouts/layers' },
  };
  const turn = {
    question: 'How do layers work?',
    page: 'app/layout',
    locale: 'en',
    messages: [
      [{ type: 'thinking', thinking: 'a', signature: 'sa' }, read],
      [
        { type: 'thinking', thinking: 'b', signature: 'sb' },
        { type: 'text', text: 'They stack.' },
      ],
    ],
    tokens: 31_000,
  };

  it('signs the docs turn as it streamed', () => {
    expect(signedCopy(turn, 'docs', run)).toBe(turn);
  });

  it('signs a compact copy of the app turn, which keeps its token count', () => {
    expect(signedCopy(turn, 'app', run)).toEqual({
      question: 'How do layers work?',
      page: 'app/layout',
      locale: 'en',
      messages: [turn.messages[0], [{ type: 'text', text: 'They stack.' }]],
      compact: true,
      tokens: 31_000,
    });
  });
});
