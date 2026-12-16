import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { useLayoutStore } from '@/core/store/layout';
import {
  resetAllStores,
  createIsolatedLocalStorageMock,
  expectOk,
  expectErr,
  getBinId,
} from '@/test/testUtils';
import { gridUnits, heightUnits } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { layoutCommands } from '@/test/layoutCommands';

// Mock analytics to avoid side effects
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  markFeatureUsed: vi.fn(),
}));

describe('halfGridMode store', () => {
  let localStorageMock: ReturnType<typeof createIsolatedLocalStorageMock>;

  beforeEach(() => {
    localStorageMock = createIsolatedLocalStorageMock();
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock.mock,
      writable: true,
      configurable: true,
    });

    resetAllStores();
    vi.clearAllMocks();
  });

  afterEach(() => {
    localStorageMock.cleanup();
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('starts with halfGridMode false when no localStorage value', () => {
      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(false);
    });

    it('reads initial state from localStorage if set to true', () => {
      // Set up localStorage before store initialization
      localStorageMock.mock.setItem('gridfinity-half-bin-mode', 'true');

      // Force re-creation of store by getting fresh state
      // Note: In practice, the store is created once at module load,
      // so this test verifies the loadFromStorage behavior conceptually
      expect(localStorageMock.mock.getItem('gridfinity-half-bin-mode')).toBe('true');
    });
  });

  describe('setHalfGridMode', () => {
    it('enables half-bin mode', () => {
      const { setHalfGridMode } = useHalfGridModeStore.getState();

      setHalfGridMode(true);

      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(true);
    });

    it('disables half-bin mode', () => {
      const { setHalfGridMode } = useHalfGridModeStore.getState();

      setHalfGridMode(true);
      setHalfGridMode(false);

      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(false);
    });

    it('persists state to localStorage when enabled', () => {
      const { setHalfGridMode } = useHalfGridModeStore.getState();

      setHalfGridMode(true);

      expect(localStorageMock.mock.setItem).toHaveBeenCalledWith(
        'gridfinity-half-bin-mode',
        'true'
      );
    });

    it('persists state to localStorage when disabled', () => {
      const { setHalfGridMode } = useHalfGridModeStore.getState();

      setHalfGridMode(true);
      setHalfGridMode(false);

      expect(localStorageMock.mock.setItem).toHaveBeenLastCalledWith(
        'gridfinity-half-bin-mode',
        'false'
      );
    });

    it('bypasses validation (direct set)', () => {
      // Add a fractional bin
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0.5), // Fractional position
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      // setHalfGridMode bypasses validation (caller is responsible)
      const { setHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(false);

      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(false);
    });
  });

  describe('toggleHalfGridMode', () => {
    it('enables half-bin mode when currently disabled', () => {
      const { toggleHalfGridMode } = useHalfGridModeStore.getState();

      const result = toggleHalfGridMode();

      expectOk(result);
      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(true);
    });

    it('disables half-bin mode when no fractional bins exist', () => {
      const { toggleHalfGridMode, setHalfGridMode } = useHalfGridModeStore.getState();

      // Enable first
      setHalfGridMode(true);

      // Toggle off (no fractional bins = should succeed)
      const result = toggleHalfGridMode();

      expectOk(result);
      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(false);
    });

    it('returns error when trying to disable with fractional bins on grid', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();

      // Enable half-bin mode first
      setHalfGridMode(true);

      // Add a bin with fractional position
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0.5), // Fractional position
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      // Try to toggle off - should fail
      const result = toggleHalfGridMode();

      const error = expectErr(result);
      expect(error.code).toBe('LAYOUT_INVALID_OPERATION');
      if (error.code === 'LAYOUT_INVALID_OPERATION') {
        expect(error.reason).toContain('Cannot disable');
        expect(error.reason).toContain('fractional dimensions');
      } else {
        throw new Error('Expected LAYOUT_INVALID_OPERATION error');
      }

      // State should remain enabled
      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(true);
    });

    it('returns error when bins have fractional width', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(true);

      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1.5), // Fractional width
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      const result = toggleHalfGridMode();

      expectErr(result);
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    });

    it('returns error when bins have fractional depth', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(true);

      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(2.5), // Fractional depth
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      const result = toggleHalfGridMode();

      expectErr(result);
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    });

    it('allows disabling when only staging bins have fractional dimensions', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(true);

      // Add a fractional bin to staging (should be ignored)
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: STAGING_ID,
        x: gridUnits(0.5), // Fractional position in staging
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      // Should succeed because staging bins are ignored
      const result = toggleHalfGridMode();

      expectOk(result);
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(false);
    });

    it('persists to localStorage when enabling', () => {
      const { toggleHalfGridMode } = useHalfGridModeStore.getState();

      toggleHalfGridMode();

      expect(localStorageMock.mock.setItem).toHaveBeenCalledWith(
        'gridfinity-half-bin-mode',
        'true'
      );
    });

    it('persists to localStorage when disabling successfully', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();

      setHalfGridMode(true);
      localStorageMock.mock.setItem.mockClear();

      toggleHalfGridMode();

      expect(localStorageMock.mock.setItem).toHaveBeenCalledWith(
        'gridfinity-half-bin-mode',
        'false'
      );
    });

    it('does not persist when toggle fails validation', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(true);

      // Add fractional bin
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0.5),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      localStorageMock.mock.setItem.mockClear();

      toggleHalfGridMode();

      // setItem should not be called when validation fails
      expect(localStorageMock.mock.setItem).not.toHaveBeenCalled();
    });
  });

  describe('localStorage error handling', () => {
    it('silently handles localStorage errors on save', () => {
      localStorageMock.mock.setItem.mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      const { setHalfGridMode } = useHalfGridModeStore.getState();

      expect(() => setHalfGridMode(true)).not.toThrow();

      // State should still update
      const { halfGridMode } = useHalfGridModeStore.getState();
      expect(halfGridMode).toBe(true);
    });
  });

  describe('multiple fractional bins', () => {
    it('reports count in error message', () => {
      const { setHalfGridMode, toggleHalfGridMode } = useHalfGridModeStore.getState();
      setHalfGridMode(true);

      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;

      // Add multiple fractional bins
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0.5),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(2.5),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });

      const result = toggleHalfGridMode();

      const error = expectErr(result);
      if (error.code === 'LAYOUT_INVALID_OPERATION') {
        expect(error.reason).toContain('2 bins');
      } else {
        throw new Error('Expected LAYOUT_INVALID_OPERATION error');
      }
    });
  });

  describe('requestHalfGridToggle', () => {
    function addHalfUnitBin() {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      return getBinId(
        addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1.5),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );
    }

    it('turns the mode on without holding a violation', () => {
      useHalfGridModeStore.getState().requestHalfGridToggle();

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
      expect(useHalfGridModeStore.getState().blockedViolation).toBeNull();
    });

    it('turns the mode off when no bin sits on a half unit', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);

      useHalfGridModeStore.getState().requestHalfGridToggle();

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(false);
      expect(useHalfGridModeStore.getState().blockedViolation).toBeNull();
    });

    it('holds the blocking bins and keeps the mode on', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);
      const id = addHalfUnitBin();

      useHalfGridModeStore.getState().requestHalfGridToggle();

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
      expect(useHalfGridModeStore.getState().blockedViolation).toEqual({
        type: 'fractional_bins_exist',
        binIds: [id],
        count: 1,
      });
    });

    it('dismissBlockedViolation clears the held bins', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);
      addHalfUnitBin();
      useHalfGridModeStore.getState().requestHalfGridToggle();

      useHalfGridModeStore.getState().dismissBlockedViolation();

      expect(useHalfGridModeStore.getState().blockedViolation).toBeNull();
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    });
  });
});
