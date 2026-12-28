import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';

describe('toast store', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('addToast', () => {
    it('adds a toast with generated id and default duration', () => {
      const { addToast } = useToastStore.getState();

      addToast('Test message', 'success');

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toBe('Test message');
      expect(toasts[0].type).toBe('success');
      expect(toasts[0].id).toBeDefined();
      expect(toasts[0].duration).toBe(5000);
      expect(toasts[0].createdAt).toBeDefined();
    });

    it('adds toast with custom duration', () => {
      const { addToast } = useToastStore.getState();

      addToast('Custom duration', 'info', 10000);

      const toasts = useToastStore.getState().toasts;
      expect(toasts[0].duration).toBe(10000);
    });

    it('adds toast with zero duration (no auto-dismiss)', () => {
      const { addToast } = useToastStore.getState();

      addToast('Persistent toast', 'error', 0);

      const toasts = useToastStore.getState().toasts;
      expect(toasts[0].duration).toBe(0);
    });

    it('adds multiple toasts', () => {
      const { addToast } = useToastStore.getState();

      addToast('First', 'success');
      addToast('Second', 'error');
      addToast('Third', 'info');

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(3);
      expect(toasts[0].message).toBe('First');
      expect(toasts[1].message).toBe('Second');
      expect(toasts[2].message).toBe('Third');
    });

    it('limits toasts to maximum of 3, removing oldest', () => {
      const { addToast } = useToastStore.getState();

      addToast('First', 'success');
      addToast('Second', 'success');
      addToast('Third', 'success');
      addToast('Fourth', 'success');

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(3);
      expect(toasts[0].message).toBe('Second');
      expect(toasts[1].message).toBe('Third');
      expect(toasts[2].message).toBe('Fourth');
    });

    it('keeps a toast that waits on the user when newer toasts pass the limit', () => {
      const { addToast } = useToastStore.getState();

      addToast({
        message: 'Waits',
        type: 'error',
        duration: 0,
        action: { label: 'Try again', onClick: () => undefined },
      });
      addToast('First', 'success');
      addToast('Second', 'success');
      addToast('Third', 'success');

      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        'Waits',
        'Second',
        'Third',
      ]);
    });

    it('drops a toast that goes by itself before one that stays', () => {
      const { addToast } = useToastStore.getState();
      const action = { label: 'Try again', onClick: () => undefined };

      addToast({ message: 'Stays', type: 'error', duration: 0 });
      for (const message of ['Undid', 'Undid', 'Undid']) addToast(message, 'info');
      const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
      expect(messages()).toEqual(['Stays', 'Undid', 'Undid']);

      for (const message of ['One', 'Two'])
        addToast({ message, type: 'error', duration: 0, action });
      addToast({ message: 'Three', type: 'error', duration: 0, action });
      expect(messages()).toEqual(['One', 'Two', 'Three']);
    });

    it('shows a new toast beside three that stay, until the next one comes', () => {
      const { addToast } = useToastStore.getState();
      const action = { label: 'Try again', onClick: () => undefined };
      const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
      for (const message of ['One', 'Two', 'Three'])
        addToast({ message, type: 'error', duration: 0, action });

      addToast('Export failed', 'error');
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Export failed']);
      addToast({ message: 'Two bins are not in the ZIP', type: 'error', duration: 0 });
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Two bins are not in the ZIP']);
      addToast('Saved', 'success');
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Two bins are not in the ZIP']);
    });

    it('drops the oldest toast when every toast waits on the user', () => {
      const { addToast } = useToastStore.getState();
      const action = { label: 'Try again', onClick: () => undefined };

      for (const message of ['One', 'Two', 'Three', 'Four']) {
        addToast({ message, type: 'error', duration: 0, action });
      }

      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        'Two',
        'Three',
        'Four',
      ]);
    });

    it('never drops a toast that holds the only copy of an edit, and still shows the newest', () => {
      const { addToast } = useToastStore.getState();
      const action = { label: 'Try again', onClick: () => undefined };
      const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
      for (const message of ['One', 'Two', 'Three', 'Four'])
        addToast({ message, type: 'error', duration: 0, action, holdsOnlyCopy: true });
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Four']);

      addToast('Saved', 'success');
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Four', 'Saved']);
      addToast({ message: 'Reload', type: 'info', duration: 0, action });
      expect(messages()).toEqual(['One', 'Two', 'Three', 'Four', 'Reload']);
    });

    it('replaces a showing toast that has the same key', () => {
      const { addToast } = useToastStore.getState();

      addToast({ message: 'Saved a.stl', type: 'success', key: 'export' });
      addToast('Unrelated', 'info');
      addToast({ message: 'Saved 2 files', type: 'success', key: 'export' });

      const messages = useToastStore.getState().toasts.map((toast) => toast.message);
      expect(messages).toEqual(['Unrelated', 'Saved 2 files']);
    });

    it('generates unique ids', () => {
      const { addToast } = useToastStore.getState();

      addToast('First', 'success');
      addToast('Second', 'success');

      const toasts = useToastStore.getState().toasts;
      expect(toasts[0].id).not.toBe(toasts[1].id);
    });

    it('sets createdAt timestamp', () => {
      const { addToast } = useToastStore.getState();
      const before = Date.now();

      addToast('Test', 'info');

      const after = Date.now();
      const toast = useToastStore.getState().toasts[0];
      expect(toast.createdAt).toBeGreaterThanOrEqual(before);
      expect(toast.createdAt).toBeLessThanOrEqual(after);
    });
  });

  describe('removeToast', () => {
    it('removes specific toast by id', () => {
      const { addToast, removeToast } = useToastStore.getState();

      addToast('First', 'success');
      addToast('Second', 'error');

      const toasts = useToastStore.getState().toasts;
      const firstId = toasts[0].id;

      removeToast(firstId);

      const updatedToasts = useToastStore.getState().toasts;
      expect(updatedToasts).toHaveLength(1);
      expect(updatedToasts[0].message).toBe('Second');
    });

    it('does nothing for non-existent id', () => {
      const { addToast, removeToast } = useToastStore.getState();

      addToast('Test', 'success');
      removeToast('non-existent-id');

      expect(useToastStore.getState().toasts).toHaveLength(1);
    });
  });

  describe('toast types', () => {
    it('supports success type', () => {
      const { addToast } = useToastStore.getState();

      addToast('Success!', 'success');

      expect(useToastStore.getState().toasts[0].type).toBe('success');
    });

    it('supports error type', () => {
      const { addToast } = useToastStore.getState();

      addToast('Error!', 'error');

      expect(useToastStore.getState().toasts[0].type).toBe('error');
    });

    it('supports info type', () => {
      const { addToast } = useToastStore.getState();

      addToast('Info!', 'info');

      expect(useToastStore.getState().toasts[0].type).toBe('info');
    });
  });
});
