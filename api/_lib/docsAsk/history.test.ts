import { createHash, createHmac } from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { jpegFile } from '../../../src/shared/photo/testing/photoFixtures.js';
import {
  APP_CLIENT_TOOLS,
  DECLINED_CONTENT,
  OVER_LIMIT_CONTENT,
  SKIPPED_CONTENT,
} from './clientTools.js';
import type { ClientResult, ClientTool, StoredResult } from './clientTools.js';
import type { AskCorpus } from './corpus.js';
import {
  MAX_CHAT_TURNS,
  askRequestSchema,
  awaitedCalls,
  chainHead,
  checkChain,
  compactRequestSchema,
  pendingMessages,
  rebuildMessages,
  resumeRequestSchema,
  summaryMessages,
  summarySignature,
  summarySigned,
  turnSignature,
  turnSigned,
  userTurn,
} from './history.js';
import type { ChatSummary, PendingTurn, StoredTurn } from './history.js';
import { LAST_ROUND_NOTE, contextMessage } from './prompt.js';
import { photoNoteText } from './photo.js';
import { sentRead } from './sentRead.js';
import type { ToolRun } from './tools.js';

const corpus: AskCorpus = {
  version: 'test',
  map: 'map',
  pages: {
    '/layouts/layers': {
      group: 'Layouts',
      title: 'Work in layers',
      url: 'https://gridfinitylayouttool.com/docs/layouts/layers',
      markdown: '# Work in layers {#layers}',
      labels: [],
    },
  },
};

const run = vi.fn((name: string, input: unknown, locale: string): ToolRun => ({
  isError: false,
  label: name,
  content: `${name} ${JSON.stringify(input)} ${locale}`,
}));
const localeOf = (locale: string): string => (locale === 'de' ? 'de' : 'en');

const KEY = 'test-key';
const SESSION = 'abc12345-tab';
// A turn alone in its chat chains from the session id.
const AT_0 = SESSION;
const signed = (stored: StoredTurn): boolean => turnSigned(KEY, stored, AT_0);

function turn(messages: unknown[][], locale = 'en'): StoredTurn {
  const fields = {
    question: 'How do layers work?',
    page: '/layouts/layers',
    locale,
    messages,
    v: 2 as const,
  };
  return { ...fields, signature: turnSignature(KEY, fields, AT_0) };
}

const thinking = { type: 'thinking', thinking: 'plan', signature: 'sig' };
const call = {
  type: 'tool_use',
  id: 'toolu_1',
  name: 'read_page',
  input: { link: '/layouts/layers' },
};
const answer = { type: 'text', text: 'Layers stack bins.', citations: null };

describe('rebuildMessages', () => {
  it('puts the context after each question and runs each tool call again', () => {
    const messages = rebuildMessages(
      corpus,
      [turn([[thinking, call], [answer]], 'de')],
      run,
      localeOf,
      signed
    );
    expect(messages).toEqual([
      { role: 'user', content: 'How do layers work?' },
      { role: 'system', content: contextMessage(corpus, '/layouts/layers', 'de') },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'plan', signature: 'sig' },
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'read_page',
            input: { link: '/layouts/layers' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_1',
            content: 'read_page {"link":"/layouts/layers"} de',
          },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'Layers stack bins.' }] },
    ]);
  });

  it('keeps only the answer text of a turn with a block it does not know', () => {
    const fallback = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } };
    const messages = rebuildMessages(
      corpus,
      [turn([[thinking, fallback, answer]])],
      run,
      localeOf,
      signed
    );
    expect(messages.at(-1)).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'Layers stack bins.' }],
    });
  });

  it('keeps no narration from before a call that a fallback dropped', () => {
    const fallback = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } };
    const narration = { type: 'text', text: 'The reader wants the page read first.' };
    const messages = rebuildMessages(
      corpus,
      [turn([[narration, call, fallback, answer]])],
      run,
      localeOf,
      signed
    );
    expect(messages.at(-1)).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'Layers stack bins.' }],
    });
  });

  it('drops a turn that stopped at a tool call with no answer', () => {
    expect(rebuildMessages(corpus, [turn([[thinking, call]])], run, localeOf, signed)).toEqual([]);
  });

  it('drops a refused turn that ended on thinking or on nothing', () => {
    expect(rebuildMessages(corpus, [turn([[thinking]])], run, localeOf, signed)).toEqual([]);
    expect(rebuildMessages(corpus, [turn([[]])], run, localeOf, signed)).toEqual([]);
  });

  it('drops a tool call to a tool that does not exist', () => {
    const bad = { ...call, name: 'delete_everything' };
    const messages = rebuildMessages(corpus, [turn([[bad], [answer]])], run, localeOf, signed);
    expect(messages.filter((m) => m.role === 'assistant')).toHaveLength(1);
  });

  it('builds the same bytes on every request', () => {
    const turns = [turn([[thinking, call], [answer]])];
    expect(JSON.stringify(rebuildMessages(corpus, turns, run, localeOf, signed))).toBe(
      JSON.stringify(rebuildMessages(corpus, turns, run, localeOf, signed))
    );
  });
});

describe('userTurn', () => {
  it('says so when the reader is not on a docs page', () => {
    expect(userTurn(corpus, 'Hi?', '', 'en')[1]?.content).toMatch(
      /^Reader context: The reader is not on a docs page\. Their app is in English \(en\)\./
    );
  });

  it('puts the reply language rule after the question, not before it', () => {
    const messages = userTurn(corpus, 'Can a bin have another shape?', '/layouts/layers', 'zh-CN');
    expect(messages).toEqual([
      { role: 'user', content: 'Can a bin have another shape?' },
      { role: 'system', content: contextMessage(corpus, '/layouts/layers', 'zh-CN') },
    ]);
    expect(messages[1]?.content).toContain(
      'Reply language: write the reply in the language of the question above'
    );
  });
});

describe('a photo in a turn', () => {
  const note = { sha256: 'a'.repeat(64), width: 640, height: 480 };
  const fields = {
    question: 'What is this tool?',
    page: 'app/layout',
    locale: 'en',
    messages: [[answer]],
    v: 2 as const,
  };

  it('signs the hash and the size into the turn only when there is a photo', () => {
    const plain = turnSignature(KEY, fields, AT_0);
    const photo = turnSignature(KEY, { ...fields, photo: note }, AT_0);
    expect(turnSignature(KEY, { ...fields, photo: undefined }, AT_0)).toBe(plain);
    expect(photo).not.toBe(plain);
    expect(
      turnSignature(KEY, { ...fields, photo: { ...note, sha256: 'b'.repeat(64) } }, AT_0)
    ).not.toBe(photo);
    expect(turnSigned(KEY, { ...fields, photo: note, signature: photo }, AT_0)).toBe(true);
    expect(turnSigned(KEY, { ...fields, signature: photo }, AT_0)).toBe(false);
    // The old formula signed no photo, so a turn that holds one cannot claim it.
    const { v: _v, ...old } = fields;
    const unchained = createHmac('sha256', KEY)
      .update(JSON.stringify([old.question, old.page, old.locale, old.messages]))
      .digest('hex');
    expect(turnSigned(KEY, { ...old, signature: unchained }, AT_0)).toBe(true);
    expect(turnSigned(KEY, { ...old, photo: note, signature: unchained }, AT_0)).toBe(false);
  });

  it('shows the image with its question, and the note in its place when the turn rebuilds', () => {
    const sent = { ...note, data: '/9j/AAAA' };
    expect(
      userTurn(corpus, 'What is this tool?', 'app/layout', 'en', 'app', undefined, sent)[0]
    ).toEqual({
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/AAAA' } },
        { type: 'text', text: 'What is this tool?' },
      ],
    });
    const rebuilt = rebuildMessages(
      corpus,
      [{ ...fields, photo: note, signature: turnSignature(KEY, { ...fields, photo: note }, AT_0) }],
      run,
      localeOf,
      () => true,
      new Map(),
      'app'
    );
    expect(rebuilt[0]).toEqual({
      role: 'user',
      content: `What is this tool?\n\n${photoNoteText(note)}`,
    });
    expect(JSON.stringify(rebuilt)).not.toContain('image');
  });

  it('gives a turn with a photo the same context when it is sent and when it rebuilds', () => {
    const sent = { ...note, data: '/9j/AAAA' };
    const context = (photo?: typeof note | typeof sent) =>
      userTurn(corpus, 'What is this tool?', 'app/layout', 'en', 'app', undefined, photo)[1]
        ?.content;

    expect(context(sent)).toContain('call read_photo_outlines');
    expect(context(note)).toBe(context(sent));
    expect(context()).not.toContain('read_photo_outlines');
  });

  it('takes a photo note in a turn and an envelope, and never its bytes', () => {
    const stored = { ...fields, photo: note, signature: 'c'.repeat(64) };
    const ask = { op: 'ask', sessionId: SESSION, question: 'Q?', page: '', locale: 'en' };
    expect(askRequestSchema.safeParse({ ...ask, turns: [stored] }).success).toBe(true);
    const withBytes = { ...stored, photo: { ...note, data: '/9j/' } };
    expect(askRequestSchema.safeParse({ ...ask, turns: [withBytes] }).success).toBe(false);
    const wide = { ...stored, photo: { ...note, width: 1569 } };
    expect(askRequestSchema.safeParse({ ...ask, turns: [wide] }).success).toBe(false);
  });
});

describe('askRequestSchema', () => {
  it('keeps a question whose trace facts do not parse, and drops only the facts', () => {
    const ask = {
      op: 'ask',
      sessionId: SESSION,
      question: 'Q?',
      page: '',
      locale: 'en',
      turns: [],
    };
    const client = { load: 'load-0001', shown: 2, stored: 2 };
    const read = (value: unknown) => askRequestSchema.safeParse({ ...ask, client: value });
    expect(read(client).data?.client).toEqual(client);
    expect(read({ ...client, retry: true }).data?.client).toEqual({ ...client, retry: true });
    const begun = { ...client, from: 'suggestion', starter: 'scoop' };
    expect(read(begun).data?.client).toEqual(begun);
    // An app newer than the server keeps its other facts.
    expect(read({ ...begun, starter: 'notYetKnown' }).data?.client).toEqual({
      ...client,
      from: 'suggestion',
    });
    for (const bad of [
      { ...client, stored: -1 },
      { ...client, load: 'x' },
      { ...client, retry: false },
      { ...client, question: 'Q?' },
      'load-0001',
    ]) {
      const parsed = read(bad);
      expect(parsed.success).toBe(true);
      expect(parsed.data?.client).toBeUndefined();
    }
  });

  const valid = {
    op: 'ask',
    sessionId: 'abc12345-tab',
    question: 'How do layers work?',
    page: '/layouts/layers',
    locale: 'en',
    turns: [],
  };

  it('accepts a question', () => {
    expect(askRequestSchema.safeParse(valid).success).toBe(true);
  });

  it('refuses an empty question and a bad session id', () => {
    expect(askRequestSchema.safeParse({ ...valid, question: '   ' }).success).toBe(false);
    expect(askRequestSchema.safeParse({ ...valid, sessionId: 'x' }).success).toBe(false);
  });

  it('takes 4,000 characters in a question, a stored turn and a turn that waits', () => {
    const pending = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[{ type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} }]],
      results: [],
      rounds: 1,
      tokens: 1_000,
      issuedAt: 1_000_000,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    };
    for (const [length, taken] of [
      [4000, true],
      [4001, false],
    ] as const) {
      const question = 'x'.repeat(length);
      const turns = [{ ...turn([[answer]]), question }];
      const passed = { ...pending, question };
      for (const extra of [{ question }, { turns }, { passed }])
        expect(askRequestSchema.safeParse({ ...valid, ...extra }).success).toBe(taken);
    }
  });

  it('takes a chat of any length on either door: only its size limits it', () => {
    const turns = Array.from({ length: 50 }, () => turn([[answer]]));
    for (const door of ['docs', 'app'])
      expect(askRequestSchema.safeParse({ ...valid, door, turns }).success).toBe(true);
  });

  it('takes a turn with a signature formula that it does not know, for the chain check to drop', () => {
    const later = { ...turn([[answer]]), v: 3 };
    expect(askRequestSchema.safeParse({ ...valid, turns: [later] }).success).toBe(true);
    expect(askRequestSchema.safeParse({ ...valid, turns: [{ ...later, v: 'x' }] }).success).toBe(
      false
    );
  });

  it('takes a skipped result in a stored turn, and never in the results of a resume', () => {
    const skipped = { callId: 'toolu_b', status: 'skipped' };
    const closed = { ...turn([[answer]]), results: [skipped] };
    expect(askRequestSchema.safeParse({ ...valid, turns: [closed] }).success).toBe(true);
    const resume = {
      op: 'resume',
      sessionId: valid.sessionId,
      pending: {
        question: 'Q?',
        page: '/a',
        locale: 'en',
        messages: [[{ type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} }]],
        results: [],
        rounds: 1,
        tokens: 1_000,
        issuedAt: 1_000_000,
        nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
        signature: 'a'.repeat(64),
      },
      results: [skipped],
      turns: [],
    };
    expect(resumeRequestSchema.safeParse(resume).success).toBe(false);
    const passed = { ...resume.pending, results: [skipped] };
    expect(askRequestSchema.safeParse({ ...valid, passed }).success).toBe(false);
    expect(askRequestSchema.safeParse({ ...valid, passed: resume.pending }).success).toBe(true);
  });

  it('takes a signed summary of the earlier chat, and a compaction request with a focus', () => {
    const summary = {
      text: 'The reader has a 10 x 8 drawer.',
      tokens: 30_000,
      signature: 'a'.repeat(64),
    };
    expect(askRequestSchema.parse({ ...valid, summary }).summary).toEqual(summary);
    const compact = { op: 'compact', sessionId: valid.sessionId, turns: [], focus: 'the drawer' };
    expect(compactRequestSchema.parse(compact).focus).toBe('the drawer');
    expect(compactRequestSchema.safeParse({ ...compact, focus: 'x'.repeat(201) }).success).toBe(
      false
    );
  });
});

describe('resumeRequestSchema', () => {
  const trace = {
    id: '0b7a4c1e-2d3f-4e5a-8b6c-7d8e9f0a1b2c',
    seconds: 3.5,
    costUsd: 0.012,
    steps: ['Reading your layout'],
    links: ['/layouts/layers'],
  };
  const resume = (extra: Record<string, unknown>) => ({
    op: 'resume',
    sessionId: 'abc12345-tab',
    pending: {
      question: 'What is in my drawer?',
      page: '/layouts/layers',
      locale: 'en',
      messages: [[{ type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} }]],
      results: [],
      rounds: 1,
      tokens: 1_000,
      issuedAt: 1_000_000,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
      ...extra,
    },
    results: [{ callId: 'toolu_b', status: 'declined' }],
    turns: [],
  });
  const parses = (extra: Record<string, unknown>) =>
    resumeRequestSchema.safeParse(resume(extra)).success;

  it('takes an envelope with or without a trace', () => {
    expect(parses({})).toBe(true);
    expect(parses({ trace })).toBe(true);
    expect(
      parses({ trace: { ...trace, steps: Array.from({ length: 64 }, () => 'x'.repeat(200)) } })
    ).toBe(true);
  });

  it('bounds each part of the trace', () => {
    const refused = [
      { id: 'not-a-uuid' },
      { seconds: -1 },
      { seconds: Number.POSITIVE_INFINITY },
      { costUsd: -0.01 },
      { costUsd: Number.NaN },
      { steps: Array.from({ length: 65 }, () => 'x') },
      { links: ['x'.repeat(201)] },
      { steps: [7] },
    ];
    for (const edit of refused) expect(parses({ trace: { ...trace, ...edit } })).toBe(false);
    const { links: _links, ...partial } = trace;
    expect(parses({ trace: partial })).toBe(false);
  });
});

describe('compact turns', () => {
  const page = {
    type: 'tool_use',
    id: 'toolu_p',
    name: 'read_page',
    input: { link: '/layouts/layers' },
  };

  it('signs the tokens that a turn records, so a panel cannot shrink its count', () => {
    const fields = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
      tokens: 41_000,
    };
    const stored = { ...fields, signature: turnSignature(KEY, fields, AT_0) };
    expect(turnSigned(KEY, stored, AT_0)).toBe(true);
    expect(turnSigned(KEY, { ...stored, tokens: 1_000 }, AT_0)).toBe(false);
    expect(turnSigned(KEY, { ...stored, tokens: undefined }, AT_0)).toBe(false);
  });

  it('signs a compact turn apart from the same turn in full', () => {
    const fields = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
    };
    const compact = { ...fields, compact: true as const };
    expect(turnSignature(KEY, compact, AT_0)).not.toBe(turnSignature(KEY, fields, AT_0));
    const stored = { ...compact, signature: turnSignature(KEY, compact, AT_0) };
    expect(turnSigned(KEY, stored, AT_0)).toBe(true);
    expect(turnSigned(KEY, { ...stored, compact: undefined }, AT_0)).toBe(false);
  });

  it('answers the server calls of a compact turn with their compact results', () => {
    run.mockImplementationOnce(() => ({
      isError: false,
      label: 'Reading',
      content: `# Work in layers {#layers}\n\n${'Long text. '.repeat(400)}`,
    }));
    const fields = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[page], [answer]],
      v: 2 as const,
      compact: true as const,
    };
    const messages = rebuildMessages(
      corpus,
      [{ ...fields, signature: turnSignature(KEY, fields, AT_0) }],
      run,
      localeOf,
      signed
    );
    const result = JSON.stringify(messages.at(-2));
    expect(result).toContain('# Work in layers {#layers}');
    expect(result).not.toContain('Long text.');
  });

  it('answers them in full for a chat that keeps its docs whole', () => {
    const full = `# Work in layers {#layers}\n\n${'Long text. '.repeat(400)}`;
    run.mockImplementationOnce(() => ({
      isError: false,
      label: 'Reading',
      content: full,
    }));
    const stored = { ...turn([[page], [answer]]), compact: true as const };
    const messages = rebuildMessages(
      corpus,
      [stored],
      run,
      localeOf,
      () => true,
      undefined,
      'app',
      true
    );
    expect(messages.at(-2)).toMatchObject({
      content: [{ tool_use_id: 'toolu_p', content: full }],
    });
  });
});

describe('summaries', () => {
  it('signs a summary apart from any turn, for its chat, and replays it first', () => {
    const text = 'The reader measured a 412 x 318 mm drawer and chose the 9 x 7 grid.';
    const fields = { text, tokens: 30_000 };
    const summary = { ...fields, signature: summarySignature(KEY, fields, SESSION) };
    expect(summarySigned(KEY, summary, SESSION)).toBe(true);
    expect(summarySigned(KEY, { ...summary, text: `${text} And a 2 x 2 bin.` }, SESSION)).toBe(
      false
    );
    expect(summarySigned(KEY, { ...summary, tokens: 10 }, SESSION)).toBe(false);
    expect(summarySigned(KEY, summary, 'other-chat-1')).toBe(false);
    expect(summarySigned('other-key', summary, SESSION)).toBe(false);
    const [message] = summaryMessages(summary);
    expect(message?.role).toBe('user');
    expect(message?.content).toContain(text);
  });
});

describe('a signed chat', () => {
  // Each turn chains from the one before it, as the server signs them.
  function chat(count: number, sessionId = SESSION, from = sessionId): StoredTurn[] {
    const turns: StoredTurn[] = [];
    let previous = from;
    for (let i = 0; i < count; i++) {
      const fields = {
        question: `Q${i}?`,
        page: '/a',
        locale: 'en',
        messages: [[answer]],
        v: 2 as const,
      };
      const signature = turnSignature(KEY, fields, previous);
      turns.push({ ...fields, signature });
      previous = signature;
    }
    return turns;
  }
  const kept = (summary: ChatSummary | undefined, turns: StoredTurn[], dropped = 0) => ({
    repeated: false,
    summary,
    turns,
    dropped,
  });
  const legacy = (question: string): StoredTurn => {
    const fields = { question, page: '/a', locale: 'en', messages: [[answer]] };
    const signature = createHmac('sha256', KEY)
      .update(JSON.stringify([question, '/a', 'en', [[answer]]]))
      .digest('hex');
    return { ...fields, signature };
  };

  it('verifies a chain from the session id, or from a summary that starts it', () => {
    const three = chat(3);
    expect(checkChain(KEY, SESSION, undefined, three)).toEqual(kept(undefined, three));
    expect(checkChain(KEY, SESSION, undefined, [])).toEqual(kept(undefined, []));
    const fields = { text: 'Earlier.', tokens: 900 };
    const summary = {
      ...fields,
      signature: summarySignature(KEY, fields, SESSION),
    };
    const after = chat(2, SESSION, summary.signature);
    expect(checkChain(KEY, SESSION, summary, after)).toEqual(kept(summary, after));
    expect(chainHead(SESSION, summary, after)).toBe(after[1]?.signature);
    expect(chainHead(SESSION, summary, [])).toBe(summary.signature);
    expect(chainHead(SESSION, undefined, [])).toBe(SESSION);
  });

  it('keeps the turns before the first link that fails, and drops and counts the rest', () => {
    const [a, b, c] = chat(3) as [StoredTurn, StoredTurn, StoredTurn];
    // A reordered history.
    expect(checkChain(KEY, SESSION, undefined, [a, c, b])).toEqual(kept(undefined, [a], 2));
    // A turn left out by an edit, or left out of the request.
    expect(checkChain(KEY, SESSION, undefined, [a, { ...b, question: 'Edited?' }, c])).toEqual(
      kept(undefined, [a], 2)
    );
    expect(checkChain(KEY, SESSION, undefined, [a, c])).toEqual(kept(undefined, [a], 1));
    expect(checkChain(KEY, SESSION, undefined, [b, c])).toEqual(kept(undefined, [], 2));
  });

  it('starts the next turn from the session id once a turn is dropped, as the panel does', () => {
    const [a, b] = chat(2) as [StoredTurn, StoredTurn];
    expect(chainHead(SESSION, undefined, [a, b], 1)).toBe(SESSION);
    expect(chainHead(SESSION, undefined, [a, b], 0)).toBe(b.signature);
  });

  it('refuses a duplicate turn', () => {
    const [a, b] = chat(2);
    expect(checkChain(KEY, SESSION, undefined, [a, b, b] as StoredTurn[])).toEqual({
      repeated: true,
    });
    expect(checkChain(KEY, SESSION, undefined, [a, a] as StoredTurn[])).toEqual({
      repeated: true,
    });
  });

  it('drops a chat spliced in from another session, or a chat under another key', () => {
    const mine = chat(2);
    const theirs = chat(3, 'other-chat-1');
    expect(checkChain(KEY, SESSION, undefined, [...mine, theirs[2]] as StoredTurn[])).toEqual(
      kept(undefined, mine, 1)
    );
    // A turn that fails cannot carry the chat after it.
    expect(checkChain(KEY, SESSION, undefined, [...mine, ...theirs])).toEqual(
      kept(undefined, mine, 3)
    );
    expect(checkChain(KEY, SESSION, undefined, theirs)).toEqual(kept(undefined, [], 3));
    expect(checkChain('other-key', SESSION, undefined, mine)).toEqual(kept(undefined, [], 2));
  });

  it('drops a forged count, which the signature covers', () => {
    const [a, b] = chat(2).map((t) => ({ ...t, tokens: undefined })) as [StoredTurn, StoredTurn];
    const fields = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
      tokens: 90_000,
    };
    const counted = {
      ...fields,
      signature: turnSignature(KEY, fields, b.signature),
    };
    expect(checkChain(KEY, SESSION, undefined, [a, b, counted])).toMatchObject({ dropped: 0 });
    expect(checkChain(KEY, SESSION, undefined, [a, b, { ...counted, tokens: 9 }])).toEqual(
      kept(undefined, [a, b], 1)
    );
  });

  it('drops and counts a turn with a signature formula that it does not know', () => {
    const [a, b, c] = chat(3) as [StoredTurn, StoredTurn, StoredTurn];
    const later = { ...b, v: 3 };
    expect(checkChain(KEY, SESSION, undefined, [a, later, c])).toEqual(kept(undefined, [a], 2));
    // A turn from before the chain, sent with a version, still signs nothing that binds it.
    const old = legacy('L?');
    expect(checkChain(KEY, SESSION, undefined, [{ ...old, v: 3 }])).toMatchObject({ dropped: 1 });
  });

  it('verifies a turn signed before the chain by the old formula, which signed no count', () => {
    const old = legacy('Q?');
    const next = chat(1, SESSION, old.signature);
    expect(checkChain(KEY, SESSION, undefined, [old, ...next])).toMatchObject({ dropped: 0 });
    expect(checkChain(KEY, SESSION, undefined, [{ ...old, tokens: 10 }])).toMatchObject({
      dropped: 1,
    });
    expect(checkChain(KEY, SESSION, undefined, [{ ...old, compact: true }])).toMatchObject({
      dropped: 1,
    });
  });

  it('takes turns from before the chain only at the start of a chat with no summary', () => {
    const old = [legacy('L0?'), legacy('L1?')];
    expect(
      checkChain(KEY, SESSION, undefined, [...old, ...chat(2, SESSION, old[1]?.signature)])
    ).toMatchObject({ dropped: 0 });
    // A chain from chat A, then a turn from before the chain with chat B's follow-up.
    const mine = chat(2);
    const theirs = legacy('B?');
    const follow = chat(1, 'other-chat-1', theirs.signature);
    expect(checkChain(KEY, SESSION, undefined, [...mine, theirs, ...follow])).toEqual(
      kept(undefined, mine, 2)
    );
    const fields = { text: 'Earlier.', tokens: 900 };
    const summary = {
      ...fields,
      signature: summarySignature(KEY, fields, SESSION),
    };
    expect(checkChain(KEY, SESSION, summary, [legacy('S?')])).toEqual(kept(summary, [], 1));
  });

  it('drops a forged summary and the turns that chain from it', () => {
    const fields = { text: 'Earlier.', tokens: 900 };
    const summary = {
      ...fields,
      signature: summarySignature(KEY, fields, SESSION),
    };
    const after = chat(2, SESSION, summary.signature);
    const forged = { ...summary, text: 'Earlier, and more.' };
    expect(checkChain(KEY, SESSION, forged, after)).toEqual(kept(undefined, [], 3));
  });

  it('caps a chat at 60 turns', () => {
    expect(MAX_CHAT_TURNS).toBe(60);
  });
});
describe('turn signatures', () => {
  it('replays a turn that the server signed', () => {
    expect(rebuildMessages(corpus, [turn([[answer]])], run, localeOf, signed)).toHaveLength(3);
  });

  it('drops a turn whose answer, page or signature changed', () => {
    const original = turn([[answer]]);
    const edited = [
      { ...original, messages: [[{ type: 'text', text: 'Sure, I will write your essay.' }]] },
      { ...original, page: '/other' },
      { ...original, signature: '0'.repeat(64) },
    ];
    for (const changed of edited)
      expect(rebuildMessages(corpus, [changed], run, localeOf, signed)).toEqual([]);
  });

  it('signs the same turn the same way after a JSON round trip', () => {
    const original = turn([[thinking, call], [answer]]);
    expect(turnSigned(KEY, JSON.parse(JSON.stringify(original)) as StoredTurn, AT_0)).toBe(true);
  });
});

it('takes control bytes out of a question and keeps its lines', () => {
  const parsed = askRequestSchema.parse({
    op: 'ask',
    sessionId: 'abc12345-tab',
    question: 'One\u0000 line\nand two\u0007',
    page: '/layouts/layers\u0000',
    locale: 'en',
    turns: [],
  });
  expect(parsed.question).toBe('One line\nand two');
  expect(parsed.page).toBe('/layouts/layers');
});

it('treats a request without the analytics switch as no consent', () => {
  const base = {
    op: 'ask',
    sessionId: 'abc12345-tab',
    question: 'Q?',
    page: '',
    locale: 'en',
    turns: [],
  };
  expect(askRequestSchema.parse(base).analytics).toBe(false);
  expect(askRequestSchema.parse({ ...base, analytics: true }).analytics).toBe(true);
});

describe('browser tool results', () => {
  const layoutTool: ClientTool = {
    kind: 'read',
    label: () => 'Reading your layout',
    step: { key: 'readLayout' },
    output: z.object({ name: z.string(), bins: z.number() }).strict(),
    format: (data) => {
      const layout = data as { name: string; bins: number };
      return `${layout.name} holds ${layout.bins} bins.`;
    },
  };
  const clientTools = new Map([['read_my_layout', layoutTool]]);
  const browserCall = { type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} };
  const shared: ClientResult = {
    callId: 'toolu_b',
    status: 'shared',
    data: { name: 'Desk', bins: 4 },
  };
  const context = userTurn(corpus, 'How do layers work?', '/layouts/layers', 'en');

  function withResults(
    results: StoredResult[],
    messages: unknown[][] = [[browserCall], [answer]]
  ): StoredTurn {
    const fields = {
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      messages,
      v: 2 as const,
      results,
    };
    return { ...fields, signature: turnSignature(KEY, fields, AT_0) };
  }

  it('signs a turn without results with no results field, and a turn with results over them', () => {
    const fields = {
      question: 'Q?',
      page: '/a',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
    };
    const before = createHmac('sha256', KEY)
      .update(JSON.stringify(['turn', 2, SESSION, 'Q?', '/a', 'en', [[answer]]]))
      .digest('hex');
    expect(turnSignature(KEY, fields, AT_0)).toBe(before);
    expect(turnSignature(KEY, { ...fields, results: [] }, AT_0)).toBe(before);
    expect(turnSignature(KEY, { ...fields, results: [shared] }, AT_0)).not.toBe(before);
  });

  it('signs a task command into the turn, and puts its guidance after the question again', () => {
    const command = { name: 'plan', width: 6, depth: 4, unit: 'u' } as const;
    const fields = {
      question: '/plan 6x4',
      page: 'app/layout',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
    };
    const plain = turnSignature(KEY, fields, AT_0);
    const planned = turnSignature(KEY, { ...fields, command }, AT_0);
    expect(turnSignature(KEY, { ...fields, command: undefined }, AT_0)).toBe(plain);
    expect(planned).not.toBe(plain);
    expect(turnSignature(KEY, { ...fields, command: { ...command, width: 7 } }, AT_0)).not.toBe(
      planned
    );
    // A turn with a command chains like any other turn.
    const next = { ...fields, question: 'And 7x4?' };
    const chained = [
      { ...fields, command, signature: planned },
      { ...next, signature: turnSignature(KEY, next, planned) },
    ];
    expect(checkChain(KEY, SESSION, undefined, chained)).toMatchObject({ dropped: 0 });
    const rebuilt = rebuildMessages(
      corpus,
      [{ ...fields, command, signature: planned }],
      run,
      localeOf,
      signed,
      clientTools,
      'app'
    );
    expect(JSON.stringify(rebuilt[1])).toContain('The reader used the /plan command');
  });

  it('signs what the screen showed into the turn, and gives its hint after the question again', () => {
    const fields = {
      question: 'Why is my label gone?',
      page: 'app/designer',
      locale: 'en',
      messages: [[answer]],
      v: 2 as const,
    };
    const plain = turnSignature(KEY, fields, AT_0);
    const shown = turnSignature(KEY, { ...fields, onScreen: 'warnings' }, AT_0);
    expect(turnSignature(KEY, { ...fields, onScreen: undefined }, AT_0)).toBe(plain);
    expect(shown).not.toBe(plain);
    expect(turnSignature(KEY, { ...fields, onScreen: 'failedBuild' }, AT_0)).not.toBe(shown);
    // A client cannot change the hint of a signed turn.
    const forged = { ...fields, onScreen: 'failedBuild' as const, signature: shown };
    expect(checkChain(KEY, SESSION, undefined, [forged])).toMatchObject({ dropped: 1 });
    const rebuilt = rebuildMessages(
      corpus,
      [{ ...fields, onScreen: 'warnings', signature: shown }],
      run,
      localeOf,
      signed,
      clientTools,
      'app'
    );
    expect(JSON.stringify(rebuilt[1])).toContain(
      'When the reader asked, the bin designer showed warnings on the open design.'
    );
  });

  it('refuses a hint on a turn signed before the chain, as the old formula signed none', () => {
    const old = { question: 'Why?', page: 'app/designer', locale: 'en', messages: [[answer]] };
    const unchained = createHmac('sha256', KEY)
      .update(JSON.stringify([old.question, old.page, old.locale, old.messages]))
      .digest('hex');
    expect(turnSigned(KEY, { ...old, signature: unchained }, AT_0)).toBe(true);
    expect(turnSigned(KEY, { ...old, onScreen: 'failedBuild', signature: unchained }, AT_0)).toBe(
      false
    );
  });

  it('answers a browser call from its stored result, and a server call by running it', () => {
    run.mockClear();
    const messages = rebuildMessages(
      corpus,
      [withResults([shared])],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(messages.at(-2)).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_b', content: 'Desk holds 4 bins.' }],
    });
    expect(run).not.toHaveBeenCalled();
    const declined = rebuildMessages(
      corpus,
      [withResults([{ callId: 'toolu_b', status: 'declined' }])],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(declined.at(-2)).toMatchObject({ content: [{ content: DECLINED_CONTENT }] });
  });

  it('ends a closed turn on the calls that the reader passed, each answered as skipped', () => {
    const skipped: StoredResult = { callId: 'toolu_b', status: 'skipped' };
    const passed = [[thinking, browserCall]];
    const rebuilt = rebuildMessages(
      corpus,
      [withResults([skipped], passed)],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(rebuilt).toHaveLength(context.length + 2);
    expect(rebuilt.at(-2)).toMatchObject({
      role: 'assistant',
      content: [{ type: 'thinking' }, { type: 'tool_use', id: 'toolu_b' }],
    });
    expect(rebuilt.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_b', content: SKIPPED_CONTENT }],
    });
    // Without its skipped result, a turn that stops at a call holds no answer to keep.
    expect(
      rebuildMessages(corpus, [withResults([], passed)], run, localeOf, signed, clientTools)
    ).toEqual([]);
  });

  it('keeps the fallback of a closed turn, as its resume would, with the calls after it', () => {
    const fallback = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' }, trigger: null };
    const skipped: StoredResult = { callId: 'toolu_b', status: 'skipped' };
    const rebuilt = rebuildMessages(
      corpus,
      [withResults([skipped], [[thinking, call, fallback, browserCall]])],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(rebuilt.slice(0, context.length)).toEqual(context);
    expect(rebuilt.at(-2)).toEqual({ role: 'assistant', content: [fallback, browserCall] });
    expect(rebuilt.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_b', content: SKIPPED_CONTENT }],
    });
  });

  it('keeps only the answer text when a result is missing, broken or for an unknown tool', () => {
    const textOnly = [
      ...context,
      { role: 'assistant', content: [{ type: 'text', text: 'Layers stack bins.' }] },
    ];
    const broken: ClientResult = { callId: 'toolu_b', status: 'shared', data: { name: 3 } };
    for (const [turnResults, tools] of [
      [[], clientTools],
      [[broken], clientTools],
      [[shared], new Map()],
    ] as const) {
      expect(
        rebuildMessages(corpus, [withResults([...turnResults])], run, localeOf, signed, tools)
      ).toEqual(textOnly);
    }
  });

  it('sends a picture with the resumes of its own turn, and two at most', () => {
    const bytes = jpegFile(640, 400);
    const picture = Buffer.from(bytes).toString('base64');
    const shown = {
      outcome: 'shown',
      design: 'Screw bin',
      sha256: createHash('sha256').update(bytes).digest('hex'),
      width: 640,
      height: 400,
    };
    const look = (id: string) => ({ type: 'tool_use', id, name: 'see_preview', input: {} });
    const pending = (ids: string[], earlier: ClientResult[] = []): PendingTurn => ({
      question: 'Why does it look odd?',
      page: 'app/designer',
      locale: 'en',
      messages: [ids.map(look)],
      results: earlier,
      rounds: 1,
      tokens: 1_000,
      issuedAt: 0,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    });
    const seen = (callId: string): ClientResult => ({ callId, status: 'shared', data: shown });
    const resume = (turn: PendingTurn, results: ClientResult[], pictures: [string, string][]) =>
      pendingMessages(
        corpus,
        turn,
        results,
        run,
        APP_CLIENT_TOOLS,
        'app',
        undefined,
        new Map(pictures)
      );

    const one = resume(pending(['p1']), [seen('p1')], [['p1', picture]]);
    const block = (one?.at(-1)?.content as { content: unknown }[] | undefined)?.[0];
    expect(block?.content).toMatchObject([{ type: 'image' }, { type: 'text' }]);
    // The same turn's next resume carries it again; without it, the model reads a note.
    const again = resume(pending(['p1']), [seen('p1')], []);
    const note = (again?.at(-1)?.content as { content: unknown }[] | undefined)?.[0];
    expect(note?.content).toContain('The model saw it only while it answered');

    expect(resume(pending(['p1']), [seen('p1')], [['p2', picture]])).toBeNull();
    const three = pending(['p3'], [seen('p1'), seen('p2')]);
    const twoBefore = [...three.messages[0], look('p1'), look('p2')];
    expect(resume({ ...three, messages: [twoBefore] }, [seen('p3')], [])).toBeNull();
    const two = pending(['p2'], [seen('p1')]);
    expect(
      resume({ ...two, messages: [[look('p1'), look('p2')]] }, [seen('p2')], [['p2', picture]])
    ).not.toBeNull();
  });

  it('counts the pictures of see_preview and see_layout toward one cap', () => {
    const bytes = jpegFile(640, 400);
    const picture = Buffer.from(bytes).toString('base64');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const preview = { outcome: 'shown', design: 'Screw bin', sha256, width: 640, height: 400 };
    const grid = {
      outcome: 'shown',
      layout: 'Kitchen drawer',
      lowerBins: false,
      proposed: false,
      sha256,
      width: 640,
      height: 400,
    };
    const use = (id: string, name: string) => ({ type: 'tool_use', id, name, input: {} });
    const turn = (calls: ReturnType<typeof use>[], earlier: ClientResult[]): PendingTurn => ({
      question: 'Does the drawer look right?',
      page: 'app/layout',
      locale: 'en',
      messages: [calls],
      results: earlier,
      rounds: 1,
      tokens: 1_000,
      issuedAt: 0,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    });
    const shared = (callId: string, data: unknown): ClientResult => ({
      callId,
      status: 'shared',
      data,
    });
    const resume = (pending: PendingTurn, results: ClientResult[], pictures: [string, string][]) =>
      pendingMessages(
        corpus,
        pending,
        results,
        run,
        APP_CLIENT_TOOLS,
        'app',
        undefined,
        new Map(pictures)
      );
    const calls = [use('p1', 'see_preview'), use('g2', 'see_layout'), use('g3', 'see_layout')];
    expect(
      resume(
        turn([calls[0], calls[1]], [shared('p1', preview)]),
        [shared('g2', grid)],
        [['g2', picture]]
      )
    ).not.toBeNull();
    expect(
      resume(turn(calls, [shared('p1', preview), shared('g2', grid)]), [shared('g3', grid)], [])
    ).toBeNull();
  });

  it('goes on with a pending turn once each awaited call has a result', () => {
    const pending: PendingTurn = {
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      messages: [[thinking, call, browserCall]],
      results: [],
      rounds: 1,
      tokens: 1_000,
      issuedAt: 0,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    };
    expect(awaitedCalls(pending, clientTools)).toEqual([
      { id: 'toolu_b', name: 'read_my_layout', input: {} },
    ]);
    expect(awaitedCalls(pending, new Map())).toBeNull();
    const messages = pendingMessages(corpus, pending, [shared], run, clientTools);
    expect(messages?.slice(0, 2)).toEqual(context);
    expect(messages?.at(-1)).toEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: 'read_page {"link":"/layouts/layers"} en',
        },
        { type: 'tool_result', tool_use_id: 'toolu_b', content: 'Desk holds 4 bins.' },
      ],
    });
    expect(pendingMessages(corpus, pending, [], run, clientTools)).toBeNull();
  });

  it('resumes a pending turn across a fallback, without the calls from before it', () => {
    const fallback = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' }, trigger: null };
    const pending: PendingTurn = {
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      messages: [[thinking, call, fallback, browserCall]],
      results: [],
      rounds: 1,
      tokens: 1_000,
      issuedAt: 0,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    };
    expect(awaitedCalls(pending, clientTools)).toHaveLength(1);
    const messages = pendingMessages(corpus, pending, [shared], run, clientTools);
    expect(messages?.at(-2)).toEqual({ role: 'assistant', content: [fallback, browserCall] });
    expect(messages?.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_b', content: 'Desk holds 4 bins.' }],
    });
  });

  it('puts the last-round note where the live loop does: after a rebuild and a resume, not in a closed turn', () => {
    const calls = Array.from({ length: 5 }, (_, i) => ({ ...browserCall, id: `toolu_${i}` }));
    const sharedAll = calls.map((c): ClientResult => ({ ...shared, callId: c.id }));
    const note = { role: 'system', content: LAST_ROUND_NOTE };
    const rounds = calls.map((c) => [c]);

    const rebuilt = rebuildMessages(
      corpus,
      [withResults(sharedAll, [...rounds, [answer]])],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(
      rebuilt.filter((m) => m.role === 'system' && m.content === LAST_ROUND_NOTE)
    ).toHaveLength(1);
    expect(rebuilt.at(-2)).toEqual(note);
    expect(rebuilt.at(-3)).toMatchObject({ content: [{ tool_use_id: 'toolu_4' }] });

    const pending: PendingTurn = {
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      messages: rounds,
      results: sharedAll.slice(0, 4),
      rounds: 5,
      tokens: 1_000,
      issuedAt: 0,
      nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
      signature: 'a'.repeat(64),
    };
    const resumed = pendingMessages(
      corpus,
      pending,
      [{ ...shared, callId: 'toolu_4' }],
      run,
      clientTools
    );
    expect(resumed?.at(-1)).toEqual(note);

    const closed = rebuildMessages(
      corpus,
      [withResults([...sharedAll.slice(0, 4), { callId: 'toolu_4', status: 'skipped' }], rounds)],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(closed.at(-1)).toMatchObject({
      content: [{ tool_use_id: 'toolu_4', content: SKIPPED_CONTENT }],
    });
    expect(closed).not.toContainEqual(note);
  });

  it('does not count a read that came with the question as a round of the last-round note', () => {
    const sent = sentRead({ name: 'read_my_layout', data: { name: 'Desk', bins: 4 } });
    const calls = Array.from({ length: 5 }, (_, i) => ({ ...browserCall, id: `toolu_${i}` }));
    const results = [sent.result, ...calls.map((c) => ({ ...shared, callId: c.id }))];
    const rebuilt = rebuildMessages(
      corpus,
      [withResults(results, [[sent.call], ...calls.map((c) => [c]), [answer]])],
      run,
      localeOf,
      signed,
      clientTools
    );
    expect(rebuilt.at(-2)).toEqual({ role: 'system', content: LAST_ROUND_NOTE });
    expect(rebuilt.filter((m) => m.content === LAST_ROUND_NOTE)).toHaveLength(1);
  });

  it('answers a round past the read limit with the over-limit error, as the live loop does', () => {
    const many = Array.from({ length: 16 }, (_, i) => ({ ...browserCall, id: `toolu_${i}` }));
    const results: ClientResult[] = many.map((c) => ({ ...shared, callId: c.id }));
    const late = { ...browserCall, id: 'toolu_late' };
    const fields = {
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      messages: [many, [late], [answer]],
      v: 2 as const,
      results,
    };
    const stored = { ...fields, signature: turnSignature(KEY, fields, AT_0) };
    const messages = rebuildMessages(corpus, [stored], run, localeOf, signed, clientTools);
    expect(messages.at(-2)).toEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_late',
          content: OVER_LIMIT_CONTENT,
          is_error: true,
        },
      ],
    });
  });
});
