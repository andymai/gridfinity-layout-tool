import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Exchange, PreparedCall } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type { ChatBridge, ChatSnapshot } from '../utils/askAiChat';
import type * as AskAiChat from '../utils/askAiChat';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { readPhotoOutlines } from '../utils/photoTrace';
import { useChatBridge } from './useAskAiChat';

const held = vi.hoisted(() => ({
  bridge: null as unknown,
  chat: null as unknown,
  gone: new Map<unknown, AbortSignal>(),
}));
// One signal for each photo, as the chat gives for a photo that it holds.
const goneFor = (photo: unknown): AbortSignal => {
  const signal = held.gone.get(photo) ?? new AbortController().signal;
  held.gone.set(photo, signal);
  return signal;
};

vi.mock('../utils/askAiChat', async (original) => {
  const actual = await original<typeof AskAiChat>();
  return {
    ...actual,
    setChatBridge: (bridge: unknown) => {
      held.bridge = bridge;
    },
    chatSnapshot: () => (held.chat as ChatSnapshot | null) ?? actual.chatSnapshot(),
    photoGone: (photo: unknown) => goneFor(photo),
  };
});
vi.mock('../utils/photoTrace', () => ({
  readPhotoOutlines: vi.fn(() => Promise.resolve({ photo: null, missing: 'noTool' })),
}));

const addBin: PreparedCall = {
  id: 'toolu_add',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: {
    input: {
      summary: 'Add a bin',
      ops: [{ op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 }],
    },
    layoutId: 'desk',
  },
  unavailable: false,
};

beforeEach(() => {
  resetAllStores();
  held.chat = null;
  useAskAiDecisions.setState({ decisions: {} });
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
});

describe('the chat bridge', () => {
  it('ends the grid preview of a layout change before Apply writes it', async () => {
    const binsAtClear: number[] = [];
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      clearPreview: vi.fn(() => {
        binsAtClear.push(useLayoutStore.getState().layout.bins.length);
      }),
    };
    renderHook(() => useChatBridge(adapter));
    const result = await (held.bridge as ChatBridge).apply(addBin);
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    expect(binsAtClear).toEqual([0]);
    expect(useAskAiDecisions.getState().decisions.toolu_add).toMatchObject({ outcome: 'applied' });
  });

  it('traces the newest photo that the chat holds, also one behind the divider', async () => {
    const photo = { data: '/9j/', width: 640, height: 480 };
    const older = { ...photo, width: 320 };
    const asked = (sent?: typeof photo): Exchange => ({ photo: sent }) as Exchange;
    const chat = (earlier: Exchange[], exchanges: Exchange[]): unknown => ({ earlier, exchanges });
    const adapter = { place: () => 'app/designer/cutouts', openDesign: () => null };
    renderHook(() => useChatBridge(adapter));
    const read = () =>
      (held.bridge as ChatBridge).prepareCalls([
        { id: 'p', name: 'read_photo_outlines', input: {} },
      ]);

    held.chat = chat([asked(older)], [asked(photo), asked()]);
    await read();
    held.chat = chat([asked(older)], [asked()]);
    await read();
    held.chat = chat([], [asked()]);
    await read();

    const calls = vi.mocked(readPhotoOutlines).mock.calls;
    expect(calls.map(([sent]) => sent)).toEqual([photo, older, null]);
    expect(calls[0][1]).toBe(goneFor(photo));
    expect(calls[1][1]).toBe(goneFor(older));
    expect(calls[1][1]).not.toBe(calls[0][1]);
    expect(calls[2][1]).toBeUndefined();
  });
});
