import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { resetAllStores } from '@/test/testUtils';
import { useSettingEntries } from './useSettingEntries';

describe('useSettingEntries', () => {
  beforeEach(() => resetAllStores());

  it('lists the Ask AI switch only for a reader who can have it', () => {
    useAskAiStore.setState({ door: false });
    const { result } = renderHook(() => useSettingEntries('layout'));
    const ids = (): string[] => result.current.map(({ id }) => id);
    expect(ids()).toContain('settings/theme');
    expect(ids()).not.toContain('settings/ask-ai');
    act(() => useAskAiStore.setState({ door: true }));
    expect(ids()).toContain('settings/ask-ai');
  });

  it('keeps the list while nothing changes', () => {
    const { result, rerender } = renderHook(() => useSettingEntries('designer'));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
