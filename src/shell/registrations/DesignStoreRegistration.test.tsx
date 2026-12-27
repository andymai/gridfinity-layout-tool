import { describe, it, expect, vi, afterEach } from 'vitest';
import { getDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';

const { fakeAdapter } = vi.hoisted(() => ({
  fakeAdapter: {
    loadDesign: vi.fn(),
    saveDesign: vi.fn(),
    prepareBinParams: vi.fn(),
    listDesignSummaries: vi.fn(),
  },
}));

vi.mock('@/features/bin-designer/storage/designStoreAdapter', () => ({
  designStoreAdapter: fakeAdapter,
}));
vi.mock('@/features/bin-designer/utils/slantRowDesign', () => ({
  ensureSlantRowDesign: vi.fn(),
}));
// Startup code: the barrel would bring the whole designer with it.
vi.mock('@/features/bin-designer', () => {
  throw new Error('the registration imports the bin-designer barrel');
});

afterEach(() => {
  resetDesignStorePort();
});

describe('DesignStoreRegistration', () => {
  it('registers the bin-designer adapter with the core port on import', async () => {
    await import('@/shell/registrations/DesignStoreRegistration');
    expect(getDesignStorePort()).toBe(fakeAdapter);
  });

  it('renders nothing', async () => {
    const { DesignStoreRegistration } =
      await import('@/shell/registrations/DesignStoreRegistration');
    expect(DesignStoreRegistration()).toBeNull();
  });
});
