// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { prepareCalls } from '../../../src/features/ask-ai/utils/browserCalls.js';
import { APP_CLIENT_TOOLS } from './clientTools.js';

describe('the tools that the app door lists', () => {
  // One that the app does not know tells the reader to update an app that is current.
  it.each([...APP_CLIENT_TOOLS.keys()])('the app knows %s', async (name) => {
    const [call] = await prepareCalls([{ id: 'c', name, input: {} }], (key) => key);
    expect(call).toBeDefined();
    expect(call?.outdated).toBeUndefined();
  });
});
