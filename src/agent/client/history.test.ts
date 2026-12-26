import { describe, expect, it } from 'vitest';
import * as contract from '@/agent/contract';
import {
  answerText,
  appliedChanges,
  changeCalls,
  changedLayout,
  condensed,
  restarted,
  hasToolCall,
  isPlanView,
  loadConversation,
  messageText,
  saveConversation,
  withTurn,
  withoutLastTurn,
  sharedData,
  askShares,
  newConversation,
} from './history';
import type { StoredTurn } from './history';
import { restoredExchanges } from './exchange';

const KEY = 'gridfinity-docs:ask-ai';

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  };
}

const turn = (question: string): StoredTurn => ({
  question,
  page: '/layouts/layers',
  locale: 'en',
  signature: 'a'.repeat(64),
  messages: [
    [{ type: 'thinking', thinking: '', signature: 's' }],
    [
      { type: 'text', text: 'Yes.' },
      { type: 'text', text: ' Two.' },
    ],
  ],
});

describe('askShares', () => {
  const empty = newConversation(() => 'session-1');
  const named = {
    name: 'check',
    mode: 'layout',
    findings: [{ code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] }],
  };

  it('shares for its own photo or named /check, or for anything that goes back with it', () => {
    expect(askShares(empty, [], undefined, undefined)).toBe(false);
    expect(askShares(empty, [], undefined, { data: 'x' })).toBe(true);
    expect(askShares(empty, [], named, undefined)).toBe(true);
    expect(askShares(empty, [{ personal: true }], undefined, undefined)).toBe(true);
    const sharedTurn = {
      ...empty,
      turns: [
        { question: 'Q?', page: '/', locale: 'en', messages: [], signature: 's', personal: true },
      ],
    };
    expect(askShares(sharedTurn as typeof empty, [], undefined, undefined)).toBe(true);
    const summarized = { ...empty, summary: { text: 'S', signature: 's', shared: true } };
    expect(askShares(summarized as typeof empty, [], undefined, undefined)).toBe(true);
  });
});

describe('sharedData', () => {
  it("counts a turn whose /check findings name the reader's things", () => {
    const named = {
      name: 'check',
      mode: 'layout',
      findings: [{ code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] }],
    };
    expect(sharedData({ command: named })).toBe(true);
    expect(sharedData({ command: { ...named, findings: [] } })).toBe(false);
    expect(sharedData({})).toBe(false);
  });

  it('counts a turn that the reader sent a photo with, as its signed note says', () => {
    expect(sharedData({ photo: { sha256: 'a'.repeat(64), width: 640, height: 480 } })).toBe(true);
  });
});

describe('the conversation store', () => {
  it('starts a new chat when nothing is stored, or the entry is broken', () => {
    const storage = memory();
    expect(loadConversation(storage, KEY, () => 'id-1')).toEqual({ sessionId: 'id-1', turns: [] });
    storage.setItem(KEY, '{not json');
    expect(loadConversation(storage, KEY, () => 'id-2').sessionId).toBe('id-2');
  });

  it('keeps the chat through a reload, and drops a turn that lost its fields', () => {
    const storage = memory();
    saveConversation(storage, KEY, {
      sessionId: 'id-1',
      turns: [turn('A?'), { question: 'B?' } as never],
    });
    expect(loadConversation(storage, KEY, () => 'new').turns.map((t) => t.question)).toEqual([
      'A?',
    ]);
  });

  it('keeps the screen hint of a turn through a reload, and drops a turn whose hint is not a string', () => {
    const storage = memory();
    saveConversation(storage, KEY, {
      sessionId: 'id-1',
      turns: [
        { ...turn('A?'), onScreen: 'warnings' },
        { ...turn('B?'), onScreen: 5 },
      ],
    });
    const { turns } = loadConversation(storage, KEY, () => 'new');
    expect(turns.map((t) => [t.question, t.onScreen])).toEqual([['A?', 'warnings']]);
  });

  it('keeps every turn, since only its size limits a chat, and drops the last one for a retry', () => {
    let chat = { sessionId: 'id', turns: [] as readonly StoredTurn[] };
    for (let i = 0; i < 30; i++) chat = withTurn(chat, turn(`Q${i}?`));
    expect(chat.turns).toHaveLength(30);
    expect(chat.turns[0]?.question).toBe('Q0?');
    expect(withoutLastTurn(chat).turns.at(-1)?.question).toBe('Q28?');
  });

  it('keeps the summary, the condensed messages and the size through a reload', () => {
    const storage = memory();
    const plans = {
      '0a1b2c3d': {
        handle: '0a1b2c3d',
        title: 'Screws',
        grid: { width: 2, depth: 1 },
        bins: [],
        stashed: [],
        link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
      },
    };
    const summary = {
      text: 'A 412 x 318 mm drawer.',
      tokens: 30_000,
      signature: 'd'.repeat(64),
      shared: true,
    };
    const size = { used: 84_000, budget: 200_000, bodyLimit: 524_288 };
    const chat = {
      sessionId: 'id-1',
      summary,
      turns: [{ ...turn('B?'), v: 2, compact: true as const, tokens: 84_000 }],
      earlier: [{ question: 'A?', page: 'app/layout', text: 'Yes.', plans }],
      size,
    };
    saveConversation(storage, KEY, chat);
    expect(loadConversation(storage, KEY, () => 'new')).toEqual(chat);
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'id-2',
        turns: [{ ...turn('C?'), tokens: 'many' }],
        summary: { text: 'A bad count.', tokens: 'many', signature: 'd'.repeat(64) },
        earlier: 'x',
        size: { used: 1 },
      })
    );
    expect(loadConversation(storage, KEY, () => 'new')).toEqual({ sessionId: 'id-2', turns: [] });
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'id-3',
        turns: [],
        earlier: [
          { question: 'A?', text: 'Yes.' },
          { question: 'B?', page: 7, text: 'Yes.' },
        ],
      })
    );
    expect(loadConversation(storage, KEY, () => 'new').earlier).toEqual([
      { question: 'A?', text: 'Yes.' },
    ]);
  });

  it('condenses the chat: the summary, the kept turns signed again, and the rest for display', () => {
    const signed = (q: string, i: number) => ({
      ...turn(q),
      signature: String(i).repeat(64),
      traceId: `trace-${i}`,
      ...(i === 0 ? { results: [{ callId: 'c', status: 'shared', data: {} }] } : {}),
    });
    const before = { sessionId: 'id', turns: ['A?', 'B?', 'C?', 'D?', 'E?', 'F?'].map(signed) };
    const kept = ['C?', 'D?', 'E?', 'F?'].map((q) => ({
      ...turn(q),
      v: 2,
      signature: 'e'.repeat(64),
    }));
    const size = { used: 30_000, budget: 200_000, bodyLimit: 524_288 };
    const after = condensed(before, {
      summary: { text: 'Summary.', tokens: 30_000, signature: 'f'.repeat(64) },
      turns: kept,
      size,
    });
    expect(after.summary).toEqual({
      text: 'Summary.',
      tokens: 30_000,
      signature: 'f'.repeat(64),
      shared: true,
    });
    // The server's copies, with this tab's own fields carried over.
    expect(after.turns.map((t) => [t.question, t.signature, t.traceId])).toEqual([
      ['C?', 'e'.repeat(64), 'trace-2'],
      ['D?', 'e'.repeat(64), 'trace-3'],
      ['E?', 'e'.repeat(64), 'trace-4'],
      ['F?', 'e'.repeat(64), 'trace-5'],
    ]);
    // A? shared the reader's data, so it and every answer after it link only to this site.
    expect(after.earlier).toEqual([
      { question: 'A?', page: '/layouts/layers', text: 'Yes. Two.', personal: true },
      { question: 'B?', page: '/layouts/layers', text: 'Yes. Two.', personal: true },
    ]);
    expect(after.size).toEqual(size);
  });

  it('restarts a chat that no longer verifies, and keeps its answers for display', () => {
    const before = {
      sessionId: 'id',
      summary: { text: 'S.', signature: 'f'.repeat(64) },
      turns: [turn('A?'), turn('B?')],
      earlier: [{ question: 'Z?', text: 'Old.' }],
    };
    expect(restarted(before)).toEqual({
      sessionId: 'id',
      turns: [],
      earlier: [
        { question: 'Z?', text: 'Old.' },
        { question: 'A?', page: '/layouts/layers', text: 'Yes. Two.' },
        { question: 'B?', page: '/layouts/layers', text: 'Yes. Two.' },
      ],
    });
  });

  it('keeps the explanation of a /check fix with its condensed answer, also through a reload', () => {
    const check = { name: 'check' as const, mode: 'layout' as const, findings: [] };
    const fix = {
      ...turn('/check'),
      command: check,
      messages: [
        [
          { type: 'text', text: 'Two bins overlap.' },
          { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: {} },
        ],
        [{ type: 'text', text: 'Moved it.' }],
      ],
    };
    const chat = restarted({ sessionId: 'id', turns: [fix, turn('B?')] });
    expect(chat.earlier).toMatchObject([
      { text: 'Moved it.', lead: 'Two bins overlap.' },
      { question: 'B?' },
    ]);
    expect(chat.earlier?.[1]).not.toHaveProperty('lead');
    const storage = memory();
    saveConversation(storage, KEY, chat);
    const loaded = loadConversation(storage, KEY, () => 'new');
    expect(restoredExchanges(loaded, () => 1).earlier).toMatchObject([
      { lead: 'Two bins overlap.' },
      {},
    ]);
    saveConversation(storage, KEY, {
      ...chat,
      earlier: [{ question: '/check', text: 'A.', lead: 7 } as never],
    });
    expect(loadConversation(storage, KEY, () => 'new').earlier).toEqual([]);
  });

  it('shows the explanation of a /check once when a new question passed its fix', () => {
    const passed = {
      ...turn('/check'),
      command: { name: 'check' as const, mode: 'layout' as const, findings: [] },
      messages: [
        [
          { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: {} },
          { type: 'text', text: 'Two bins overlap.' },
        ],
      ],
    };
    const chat = { sessionId: 'id', turns: [passed] };
    const once = [{ lead: 'Two bins overlap.', text: '' }];
    expect(restoredExchanges(chat, () => 1).exchanges).toMatchObject(once);
    expect(restarted(chat).earlier).toMatchObject(once);
    const plain = { ...chat, turns: [{ ...passed, command: undefined }] };
    expect(restarted(plain).earlier).toMatchObject([{ text: 'Two bins overlap.' }]);
  });

  it('marks condensed answers that came after shared data, so they keep linking only to this site', () => {
    const shared = { ...turn('A?'), results: [{ callId: 'c', status: 'shared', data: {} }] };
    const chat = { sessionId: 'id', turns: [turn('Z?'), shared, turn('B?')] };
    expect(restarted(chat).earlier).toEqual([
      { question: 'Z?', page: '/layouts/layers', text: 'Yes. Two.' },
      { question: 'A?', page: '/layouts/layers', text: 'Yes. Two.', personal: true },
      { question: 'B?', page: '/layouts/layers', text: 'Yes. Two.', personal: true },
    ]);
    const storage = memory();
    saveConversation(storage, KEY, restarted(chat));
    expect(loadConversation(storage, KEY, () => 'new').earlier?.[2]).toMatchObject({
      personal: true,
    });
    const afterSummary = {
      sessionId: 'id',
      summary: { text: 'S.', signature: 'f'.repeat(64), shared: true },
      turns: [turn('C?')],
    };
    expect(restarted(afterSummary).earlier).toEqual([
      { question: 'C?', page: '/layouts/layers', text: 'Yes. Two.', personal: true },
    ]);
  });

  it('keeps a trace id through a reload, and drops one that is not a string', () => {
    const storage = memory();
    saveConversation(storage, KEY, {
      sessionId: 'id-1',
      turns: [{ ...turn('A?'), traceId: 'trace-1' }, { ...turn('B?'), traceId: 7 } as never],
    });
    expect(loadConversation(storage, KEY, () => 'new').turns.map((t) => t.traceId)).toEqual([
      'trace-1',
    ]);
  });

  it('keeps a plan through a reload, and drops a broken plan but not its turn', () => {
    const plan = {
      handle: '0a1b2c3d',
      title: 'Screws',
      grid: { width: 2, depth: 1 },
      bins: [{ label: 'M3', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#f87171' }],
      stashed: [],
      link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
    };
    const storage = memory();
    saveConversation(storage, KEY, {
      sessionId: 'id-1',
      turns: [
        {
          ...turn('A?'),
          plans: {
            [plan.handle]: plan,
            old: { ...plan, bins: [{ label: 'M3' }] } as never,
            bad: { ...plan, link: 'javascript:alert(1)' },
            stash: { ...plan, stashed: [null] } as never,
          },
        },
      ],
    });
    const [loaded] = loadConversation(storage, KEY, () => 'new').turns;
    expect(loaded?.question).toBe('A?');
    expect(loaded?.plans).toEqual({ [plan.handle]: plan });
    expect(isPlanView(plan)).toBe(true);
    expect(isPlanView({ ...plan, designBins: 2 })).toBe(true);
    expect(isPlanView({ ...plan, designBins: 0 })).toBe(true);
    for (const designBins of ['2', -1, 1.5, Number.NaN]) {
      expect(isPlanView({ ...plan, designBins })).toBe(false);
    }
  });

  it('tells a message with a tool call from an answer', () => {
    expect(hasToolCall([{ type: 'text', text: 'Let me look.' }, { type: 'tool_use' }])).toBe(true);
    expect(hasToolCall([{ type: 'text', text: 'Yes.' }])).toBe(false);
    expect(hasToolCall('nope')).toBe(false);
  });

  it('reads the answer text from the last message', () => {
    expect(answerText(turn('A?'))).toBe('Yes. Two.');
  });

  it('reads the text after the last tool call of one message, and nothing from other shapes', () => {
    expect(
      messageText([{ type: 'text', text: 'A' }, { type: 'tool_use' }, { type: 'text', text: 'B' }])
    ).toBe('B');
    expect(messageText([{ type: 'text', text: 'Let me look.' }, { type: 'tool_use' }])).toBe('');
    expect(
      messageText([
        { type: 'text', text: 'A' },
        { type: 'text', text: 'B' },
      ])
    ).toBe('AB');
    expect(messageText('nope')).toBe('');
  });
});

describe('the change sets of a stored turn', () => {
  const call = (id: string, name: string): unknown => ({
    type: 'tool_use',
    id,
    name,
    input: { summary: `Set ${id}` },
  });

  it('names the row of a saved item by the item, as an open gives only its id', () => {
    const call = { type: 'tool_use', id: 'm1', name: 'manage_item' };
    const messages = [[{ ...call, input: { action: 'open', kind: 'layout', id: 'garage' } }]];
    const data = {
      outcome: 'applied',
      action: 'open',
      kind: 'layout',
      id: 'garage',
      name: 'Garage',
    };
    const results = [{ callId: 'm1', status: 'shared', data }];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'm1', summary: 'Garage', decided: 'applied' },
    ]);
    expect(changeCalls({ messages, results: [{ callId: 'm1', status: 'declined' }] })).toEqual([
      { id: 'm1', summary: '', decided: 'declined' },
    ]);
  });

  it('names every item of a delete card', () => {
    const input = { action: 'delete', kind: 'layout', id: 'garage' };
    const messages = [[{ type: 'tool_use', id: 'd1', name: 'manage_item', input }]];
    const data = {
      ...input,
      outcome: 'applied',
      name: 'Garage',
      more: [{ kind: 'design', name: 'Vice' }],
    };
    const results = [{ callId: 'd1', status: 'shared', data }];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'd1', summary: 'Garage, Vice', decided: 'applied' },
    ]);
  });

  it('lists a call of each change tool that the contract names', () => {
    const names = Object.entries(contract)
      .filter(([key]) => key.startsWith('PROPOSE_'))
      .map(([, name]) => name as string);
    expect(names).toHaveLength(5);
    const messages = [names.map((name, index) => call(`toolu_${index}`, name))];
    expect(changeCalls({ messages })).toEqual(
      names.map((_, index) => ({ id: `toolu_${index}`, summary: `Set toolu_${index}` }))
    );
  });

  it('lists a rename, with its new name for a summary, and what the reader did', () => {
    const messages = [
      [
        {
          type: 'tool_use',
          id: 'toolu_n',
          name: contract.RENAME_ITEM,
          input: { kind: 'layout', id: 'desk', name: 'Garage drawer' },
        },
      ],
    ];
    const results = [
      {
        callId: 'toolu_n',
        status: 'shared',
        data: { outcome: 'applied', kind: 'layout', from: 'Desk', to: 'Garage drawer' },
      },
    ];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'toolu_n', summary: 'Garage drawer', decided: 'applied' },
    ]);
  });

  it('counts the items of a rename card, and keeps the old names that Apply left', () => {
    const more = [
      { kind: 'design', id: 'vice', name: 'Vice Grips 5' },
      { kind: 'layout', id: 'garage', name: 'Shed' },
    ];
    const messages = [
      [
        {
          type: 'tool_use',
          id: 'toolu_all',
          name: contract.RENAME_ITEM,
          input: { kind: 'layout', id: 'desk', name: 'Garage drawer', more },
        },
        {
          type: 'tool_use',
          id: 'toolu_part',
          name: contract.RENAME_ITEM,
          input: { kind: 'layout', id: 'desk', name: 'Garage drawer', more },
        },
        {
          type: 'tool_use',
          id: 'toolu_no',
          name: contract.RENAME_ITEM,
          input: { kind: 'layout', id: 'desk', name: 'Garage drawer', more },
        },
      ],
    ];
    const first = { outcome: 'applied', kind: 'layout', from: 'Desk', to: 'Garage drawer' };
    const results = [
      {
        callId: 'toolu_all',
        status: 'shared',
        data: {
          ...first,
          more: [
            { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
            { kind: 'layout', from: 'Garage', to: 'Shed' },
          ],
        },
      },
      {
        callId: 'toolu_part',
        status: 'shared',
        data: {
          ...first,
          unsaved: [
            { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
            { kind: 'layout', from: 'Garage', to: 'Shed' },
          ],
        },
      },
      { callId: 'toolu_no', status: 'declined' },
    ];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'toolu_all', summary: 'Garage drawer', decided: 'applied', rename: { items: 3 } },
      {
        id: 'toolu_part',
        summary: 'Garage drawer',
        decided: 'applied',
        rename: { items: 3, unsaved: ['Vice Grips', 'Garage'] },
      },
      { id: 'toolu_no', summary: 'Garage drawer', decided: 'declined', rename: { items: 3 } },
    ]);
  });

  it('lists an export, named by its design, as opened or not', () => {
    const messages = [
      [
        { type: 'tool_use', id: 'toolu_e', name: contract.OPEN_EXPORT, input: { kind: 'design' } },
        { type: 'tool_use', id: 'toolu_f', name: contract.OPEN_EXPORT, input: { kind: 'design' } },
        { type: 'tool_use', id: 'toolu_g', name: contract.OPEN_EXPORT, input: { kind: 'design' } },
      ],
    ];
    const results = [
      {
        callId: 'toolu_e',
        status: 'shared',
        data: { outcome: 'opened', kind: 'design', name: 'Screw bin', format: 'stl', split: null },
      },
      { callId: 'toolu_f', status: 'declined' },
      { callId: 'toolu_g', status: 'shared', data: { outcome: 'refused', reason: 'No design.' } },
    ];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'toolu_e', summary: 'Screw bin', decided: 'opened' },
      { id: 'toolu_f', summary: '', decided: 'notOpened' },
      { id: 'toolu_g', summary: '' },
    ]);
  });

  it('lists a copy of settings, named by the design to copy from, as opened or not', () => {
    const input = { toIds: ['tea'] };
    const messages = [
      [
        { type: 'tool_use', id: 'toolu_c', name: contract.OPEN_COPY_SETTINGS, input },
        { type: 'tool_use', id: 'toolu_d', name: contract.OPEN_COPY_SETTINGS, input },
      ],
    ];
    const opened = { outcome: 'opened', name: 'Whisks', settings: ['scoop'], designs: 1, skips: 0 };
    const results = [
      { callId: 'toolu_c', status: 'shared', data: opened },
      { callId: 'toolu_d', status: 'declined' },
    ];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'toolu_c', summary: 'Whisks', decided: 'opened' },
      { id: 'toolu_d', summary: '', decided: 'notOpened' },
    ]);
  });

  it('lists a report by its text, as sent or not', () => {
    const input = { kind: 'problem', text: 'The export has no bins.' };
    const messages = [
      ['toolu_s', 'toolu_n', 'toolu_f', 'toolu_o', 'toolu_u'].map((id) => ({
        type: 'tool_use',
        id,
        name: contract.SEND_REPORT,
        input,
      })),
    ];
    const results = [
      { callId: 'toolu_s', status: 'shared', data: { outcome: 'sent' } },
      { callId: 'toolu_n', status: 'declined' },
      {
        callId: 'toolu_f',
        status: 'shared',
        data: { outcome: 'refused', reason: 'No answer.', tried: true },
      },
      { callId: 'toolu_o', status: 'shared', data: { outcome: 'refused', reason: 'Off.' } },
      { callId: 'toolu_u', status: 'shared', data: { outcome: 'unconfirmed' } },
    ];
    expect(changeCalls({ messages, results })).toEqual([
      { id: 'toolu_s', summary: input.text, decided: 'sent' },
      { id: 'toolu_n', summary: input.text, decided: 'notSent' },
      { id: 'toolu_f', summary: input.text, decided: 'notSent' },
      { id: 'toolu_o', summary: input.text },
      { id: 'toolu_u', summary: input.text, decided: 'unconfirmed' },
    ]);
  });

  it('leaves out a read, a call with no id, and blocks that are no tool call', () => {
    const messages = [
      [
        { type: 'text', text: 'propose_changes' },
        { type: 'tool_use', id: 'toolu_r', name: 'read_layout', input: {} },
        { type: 'tool_use', name: 'propose_changes', input: { summary: 'No id' } },
        { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: null },
      ],
      'not a list',
    ];
    expect(changeCalls({ messages })).toEqual([{ id: 'toolu_c', summary: '' }]);
  });

  it('tells what the reader did with a set from the result of its own call only', () => {
    const messages = [
      [call('toolu_a', 'propose_changes'), call('toolu_b', 'propose_design_changes')],
    ];
    const decidedWith = (results: unknown[]): unknown[] =>
      changeCalls({ messages, results }).map((change) => change.decided);
    expect(decidedWith([{ callId: 'toolu_b', status: 'declined' }])).toEqual([
      undefined,
      'declined',
    ]);
    expect(
      decidedWith([
        { callId: 'toolu_a', status: 'shared', data: { outcome: 'applied', ids: ['b1'] } },
        { callId: 'toolu_b', status: 'shared', data: { outcome: 'applied', created: true } },
      ])
    ).toEqual(['applied', 'created']);
    expect(
      decidedWith([
        { callId: 'toolu_a', status: 'shared', data: { outcome: 'refused', reason: 'No room' } },
        { callId: 'toolu_b', status: 'unavailable' },
        { callId: 'toolu_a2', status: 'declined' },
        'junk',
        { callId: 'toolu_b', status: 'shared', data: null },
      ])
    ).toEqual([undefined, undefined]);
  });
});

describe('a change to the layout', () => {
  it('counts an applied set and a set opened in the app, not an opened export window', () => {
    const opened = { outcome: 'opened', kind: 'design', name: 'Bin', format: 'stl', split: null };
    expect(changedLayout({ outcome: 'applied', added: {} })).toBe(true);
    expect(changedLayout({ outcome: 'opened' })).toBe(true);
    expect(changedLayout(opened)).toBe(false);
    expect(changedLayout({ outcome: 'refused', reason: 'No.' })).toBe(false);
    expect(changedLayout({ outcome: 'sent' })).toBe(false);
    const turn = (data: unknown): Pick<StoredTurn, 'results'> => ({
      results: [{ callId: 'toolu_e', status: 'shared', data }],
    });
    expect(appliedChanges(turn(opened))).toBe(false);
    expect(appliedChanges(turn({ outcome: 'applied', added: {} }))).toBe(true);
    // Its question asked again could write the same report again.
    expect(appliedChanges(turn({ outcome: 'sent' }))).toBe(true);
    expect(appliedChanges(turn({ outcome: 'unconfirmed' }))).toBe(true);
    expect(appliedChanges(turn({ outcome: 'refused', reason: 'x', tried: true }))).toBe(false);
  });
});
