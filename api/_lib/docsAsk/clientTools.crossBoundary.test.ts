// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { changeCalls } from '../../../src/agent/client/history.js';
import { prepareCalls } from '../../../src/features/ask-ai/utils/browserCalls.js';
import { CHANGE_TOOLS } from '../../../src/features/ask-ai/utils/changeRefusals.js';
import { APP_CLIENT_TOOLS } from './clientTools.js';

describe('the tools that the app door lists', () => {
  // One that the app does not know tells the reader to update an app that is current.
  it.each([...APP_CLIENT_TOOLS.keys()])('the app knows %s', async (name) => {
    const [call] = await prepareCalls([{ id: 'c', name, input: {} }], (key) => key);
    expect(call).toBeDefined();
    expect(call?.outdated).toBeUndefined();
  });
});

describe('the change tools that the app door lists', () => {
  const names = [...APP_CLIENT_TOOLS.keys()];
  const changes = names.filter((name) => APP_CLIENT_TOOLS.get(name)?.kind === 'change');

  // With no row, a reload loses what became of the change.
  it('gives each one a row after a reload, and a read none', () => {
    const hasRow = (name: string): boolean =>
      changeCalls({ messages: [[{ type: 'tool_use', id: 'c', name, input: {} }]] }).length === 1;
    expect(names.filter(hasRow)).toEqual(changes);
  });

  it('are the ones that the app holds to one card', () => {
    expect([...CHANGE_TOOLS].sort()).toEqual([...changes].sort());
  });
});
