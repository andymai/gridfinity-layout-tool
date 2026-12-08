import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type { ChatBridge } from '../utils/askAiChat';
import type * as AskAiChat from '../utils/askAiChat';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { useChatBridge } from './useAskAiChat';

const held = vi.hoisted(() => ({ bridge: null as unknown }));

vi.mock('../utils/askAiChat', async (original) => ({
  ...(await original<typeof AskAiChat>()),
  setChatBridge: (bridge: unknown) => {
    held.bridge = bridge;
  },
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
});
