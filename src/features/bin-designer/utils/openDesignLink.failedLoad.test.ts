// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import { encodeDesignLink } from '@/shared/plan/designLink';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { openDesignLink } from '@/features/bin-designer/utils/openDesignLink';

const missing = new TypeError('Failed to fetch dynamically imported module: /assets/sets-a.js');
vi.mock('@/shared/toolSets/linkedSets', () => ({
  get expandLinkedSets() {
    throw missing;
  },
}));

describe('openDesignLink without the code for tool sets', () => {
  beforeEach(() => {
    resetAllStores();
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: 'open' });
    window.history.replaceState({}, '', '/designer#design=x');
  });

  it('gives the load failure to its caller and keeps the link', async () => {
    const link = expectOk(encodeDesignLink({ name: 'Tray', params: {}, toolSets: [{}] }));
    await expect(openDesignLink(link, (key) => key)).rejects.toBe(missing);
    expect(window.location.hash).toBe('#design=x');
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});
