import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';

const controller = vi.hoisted(() => ({
  startDesignPreview: vi.fn(() => true),
  clearDesignPreview: vi.fn(),
  applyDesignPreview: vi.fn((mutate: () => void) => {
    mutate();
    return true;
  }),
}));
vi.mock('./utils/designPreview', () => controller);

import { applyDesignPreview, clearDesignPreview, startDesignPreview } from './designPreviewApi';

describe('design preview API', () => {
  it('hands each call to the preview controller', async () => {
    await expect(startDesignPreview(DEFAULT_BIN_PARAMS)).resolves.toBe(true);
    expect(controller.startDesignPreview).toHaveBeenCalledWith(DEFAULT_BIN_PARAMS);

    const mutate = vi.fn();
    await expect(applyDesignPreview(mutate)).resolves.toBe(true);
    expect(mutate).toHaveBeenCalledTimes(1);

    await clearDesignPreview();
    expect(controller.clearDesignPreview).toHaveBeenCalledTimes(1);
  });
});
