import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  useSharedPreviewStore,
  INITIAL_SHARED_PREVIEW_STATE,
  isPlanPreview,
} from './sharedPreview';
import { useLayoutStore } from './layout';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import type { LayoutId } from '@/core/types';
import { createTestLayout, resetLayoutStore } from '@/test/testUtils';

describe('sharedPreviewStore', () => {
  beforeEach(() => {
    useSharedPreviewStore.setState(INITIAL_SHARED_PREVIEW_STATE);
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

    beforeEach(() => {
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });
    });

    afterEach(() => {
      resetLayoutStore();
    });

    it('is true for an unsaved plan open as the preview', () => {
      openPlan();
      expect(isPlanPreview()).toBe(true);
    });

    it('is false while another layout is active', () => {
      openPlan();
      useLayoutStore.setState({ activeLayoutId: 'layout-1' as LayoutId });
      expect(isPlanPreview()).toBe(false);
    });

    it('is false for a shared preview with no source', () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout());
      expect(isPlanPreview()).toBe(false);
    });

    it('is false for a plan that carries a cloud share id', () => {
      openPlan('share-123');
      expect(isPlanPreview()).toBe(false);
    });

    it('is false with no preview', () => {
      expect(isPlanPreview()).toBe(false);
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
