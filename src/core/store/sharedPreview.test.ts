import { describe, it, expect, beforeEach } from 'vitest';
import { useSharedPreviewStore, isPlanPreview } from '@/core/store/sharedPreview';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { binId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

describe('sharedPreviewStore', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('starts with null sharedPreview', () => {
    expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
  });

  describe('setSharedLayoutPreview', () => {
    it('sets preview with layout', () => {
      const layout = createTestLayout({ name: 'Shared Layout' });
      useSharedPreviewStore.getState().setSharedLayoutPreview(layout);

      const preview = useSharedPreviewStore.getState().sharedPreview;
      expect(preview).not.toBeNull();
      expect(preview?.layout).toBe(layout);
      expect(preview?.originalName).toBe('Shared Layout');
      expect(preview?.authorName).toBeNull();
      expect(preview?.cloudShareId).toBeNull();
      expect(preview?.permission).toBeNull();
    });

    it('sets all optional fields', () => {
      const layout = createTestLayout();
      useSharedPreviewStore
        .getState()
        .setSharedLayoutPreview(
          layout,
          'Original Name',
          'Author',
          'share-123',
          'edit',
          '2026-11-01T10:00:00.000Z'
        );

      const preview = useSharedPreviewStore.getState().sharedPreview;
      expect(preview?.originalName).toBe('Original Name');
      expect(preview?.authorName).toBe('Author');
      expect(preview?.cloudShareId).toBe('share-123');
      expect(preview?.permission).toBe('edit');
      expect(preview?.linkUpdatedAt).toBe('2026-11-01T10:00:00.000Z');
    });

    it("keeps the map from the owner's design ids to this browser's", () => {
      const store = useSharedPreviewStore.getState();
      store.setSharedLayoutPreview(createTestLayout(), 'Name', undefined, 'share-123', 'edit');
      expect(useSharedPreviewStore.getState().sharedPreview?.designIds).toBeUndefined();

      const designIds = { 'owner-a': 'local-a' };
      store.setSharedLayoutPreview(
        createTestLayout(),
        'Name',
        undefined,
        'share-123',
        'edit',
        undefined,
        designIds
      );
      expect(useSharedPreviewStore.getState().sharedPreview?.designIds).toEqual(designIds);
    });

    it('keeps the bins of a plan that have no stacking lip, only when there are some', () => {
      const store = useSharedPreviewStore.getState();
      const args = [undefined, undefined, undefined, undefined, undefined, 'plan'] as const;
      store.setSharedLayoutPreview(createTestLayout(), 'Plan', ...args, []);
      expect(useSharedPreviewStore.getState().sharedPreview?.noLipBins).toBeUndefined();
      store.setSharedLayoutPreview(createTestLayout(), 'Plan', ...args, [binId('spoons')]);
      expect(useSharedPreviewStore.getState().sharedPreview?.noLipBins).toEqual(['spoons']);
    });

    it('clears preview when null is passed', () => {
      const layout = createTestLayout();
      useSharedPreviewStore.getState().setSharedLayoutPreview(layout);
      expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();

      useSharedPreviewStore.getState().setSharedLayoutPreview(null);
      expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    });

    it('defaults originalName to layout name', () => {
      const layout = createTestLayout({ name: 'My Layout' });
      useSharedPreviewStore.getState().setSharedLayoutPreview(layout);
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('My Layout');
    });
  });

  describe('isPlanPreview', () => {
    const openPlan = (cloudShareId?: string): void => {
      useSharedPreviewStore
        .getState()
        .setSharedLayoutPreview(
          createTestLayout(),
          undefined,
          undefined,
          cloudShareId,
          undefined,
          undefined,
          undefined,
          'plan'
        );
    };

    it('is true for an unsaved plan open as the preview', () => {
      openPlan();
      expect(isPlanPreview(SHARED_PREVIEW_ID)).toBe(true);
    });

    it('is false while another layout is active', () => {
      openPlan();
      expect(isPlanPreview('layout-1')).toBe(false);
      expect(isPlanPreview(null)).toBe(false);
    });

    it('is false for a shared preview with no source', () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout());
      expect(isPlanPreview(SHARED_PREVIEW_ID)).toBe(false);
    });

    it('is false for a plan that carries a cloud share id', () => {
      openPlan('share-123');
      expect(isPlanPreview(SHARED_PREVIEW_ID)).toBe(false);
    });

    it('is false with no preview', () => {
      expect(isPlanPreview(SHARED_PREVIEW_ID)).toBe(false);
    });
  });

  describe('clearSharedLayoutPreview', () => {
    it('clears the preview', () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout());
      useSharedPreviewStore.getState().clearSharedLayoutPreview();
      expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    });
  });
});
