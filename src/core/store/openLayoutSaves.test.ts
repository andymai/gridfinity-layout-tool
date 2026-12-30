import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  baseOf,
  isOwnName,
  isStoredCopy,
  noteEntryTimeKept,
  leaveOpenLayout,
  noteOpenLayoutSaved,
  noteOpenLayoutWrite,
  noteOwnName,
  notePulledCopy,
  noteStoredCopy,
  readOpenLayout,
  saveOpenLayout,
  savedLaterCopy,
} from './openLayoutSaves';
import { useLayoutStore } from './layout';
import { useLibraryStore } from './library';
import { SHARED_PREVIEW_ID, createDefaultLayout } from '@/core/constants';
import { err, isErr, ok, storageQuotaExceeded } from '@/core/result';
import { saveLayoutWithMetadata } from '@/core/storage';
import type * as Storage from '@/core/storage';
import type { SaveResult } from '@/core/storage';
import { resetAllStores } from '@/test/testUtils';
import { layoutId } from '@/core/types';
import type { Layout, LayoutLibrary } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

// The save's entry and id are not what these tests check.
const savedTo = (library: LayoutLibrary) => ok({ library } as SaveResult);

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof Storage>()),
  saveLayoutWithMetadata: vi.fn(),
}));

function open(id: string): void {
  useLayoutStore.getState().importLayout(createDefaultLayout(), layoutId(id), 'init');
}

function openStored(id: string): Layout {
  open(id);
  const { layout } = useLayoutStore.getState();
  noteStoredCopy(id, layout);
  return layout;
}

describe('open layout saves', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('orders two reads of the open layout', () => {
    open('first');
    const earlier = readOpenLayout();
    const later = readOpenLayout();

    expect(earlier.id).toBe('first');
    expect(later.readAt).toBeGreaterThan(earlier.readAt);
  });

  it('tells a read that a later copy of its layout is saved', () => {
    open('later-copy');
    const earlier = readOpenLayout();
    const later = readOpenLayout();

    noteOpenLayoutSaved(later);

    expect(savedLaterCopy(earlier)).toBe(true);
    expect(savedLaterCopy(later)).toBe(false);
  });

  it('knows each name that this tab gave a layout until storage settles on a copy', () => {
    const id = layoutId('named');
    openStored(id);
    noteOwnName(id, 'First');
    layoutCommands.setName('Second');
    noteOpenLayoutWrite(readOpenLayout());

    expect(isOwnName(id, 'First')).toBe(true);
    expect(isOwnName(id, 'Second')).toBe(true);
    expect(isOwnName(id, 'Theirs')).toBe(false);
    expect(isOwnName(layoutId('other'), 'First')).toBe(false);

    noteOpenLayoutSaved(readOpenLayout());

    expect(isOwnName(id, 'First')).toBe(false);
    expect(isOwnName(id, 'Second')).toBe(false);
  });

  it('keeps the entry time that a move kept when a later move keeps another', () => {
    open('moved');
    const first = { ...readOpenLayout(), base: 2_000 };
    noteEntryTimeKept('moved', 2_000, 1_000);
    const second = { ...readOpenLayout(), base: 3_000 };
    noteEntryTimeKept('moved', 3_000, 2_500);

    expect(baseOf(first)).toBe(1_000);
    expect(baseOf(second)).toBe(2_500);
  });

  it('counts the entry time that a move kept only for a read before its end, and not after a pull', () => {
    open('moved');
    const during = { ...readOpenLayout(), base: 2_000 };
    noteEntryTimeKept('moved', 2_000, 1_000);
    const after = { ...readOpenLayout(), base: 2_000 };

    expect(baseOf(during)).toBe(1_000);
    expect(baseOf(after)).toBe(2_000);

    notePulledCopy('moved', 5_000);
    expect(baseOf(during)).toBe(5_000);
  });

  it('does not count an earlier copy, or a copy of another layout', () => {
    open('kept');
    const earlier = readOpenLayout();
    const read = readOpenLayout();
    noteOpenLayoutSaved(earlier);
    open('other');
    noteOpenLayoutSaved(readOpenLayout());

    expect(savedLaterCopy(read)).toBe(false);
  });

  describe('a pulled copy', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function readAt(id: string, time: number): ReturnType<typeof readOpenLayout> {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(time);
      open(id);
      return readOpenLayout();
    }

    it('counts against an earlier read when its modifiedAt is newer', () => {
      const read = readAt('pull-newer', 1_000);
      notePulledCopy('pull-newer', 2_000);

      expect(savedLaterCopy(read)).toBe(true);
    });

    it('does not count when its modifiedAt is older or equal, as in sync', () => {
      const older = readAt('pull-older', 1_000);
      notePulledCopy('pull-older', 999);
      const equal = readAt('pull-equal', 1_000);
      notePulledCopy('pull-equal', 1_000);

      expect(savedLaterCopy(older)).toBe(false);
      expect(savedLaterCopy(equal)).toBe(false);
    });

    it('does not count against a read made after it landed', () => {
      readAt('pull-first', 1_000);
      notePulledCopy('pull-first', 5_000);
      const after = readOpenLayout();

      expect(savedLaterCopy(after)).toBe(false);
    });
  });

  describe('the open layout a pull put in the store', () => {
    function pullInto(id: string): Layout {
      open(id);
      const pulled = createDefaultLayout();
      useLayoutStore.getState().importLayout(pulled, layoutId(id), 'remote');
      const inStore = useLayoutStore.getState().layout;
      notePulledCopy(id, 1_000, inStore);
      return inStore;
    }

    it('is the pulled copy until it is edited', () => {
      pullInto('pulled');
      expect(isStoredCopy(readOpenLayout())).toBe(true);

      layoutCommands.setName('edited');
      expect(isStoredCopy(readOpenLayout())).toBe(false);
    });

    it('is not the pulled copy once a write of another copy starts, even if the store returns to it', () => {
      const pulled = pullInto('undone');
      layoutCommands.setName('edited');
      noteOpenLayoutWrite(readOpenLayout());

      useLayoutStore.getState().importLayout(pulled, layoutId('undone'), 'local');
      expect(isStoredCopy(readOpenLayout())).toBe(false);
    });

    it('does not count a pull that did not reach the store, or another layout', () => {
      open('closed');
      notePulledCopy('closed', 1_000);
      expect(isStoredCopy(readOpenLayout())).toBe(false);

      pullInto('first');
      open('second');
      expect(isStoredCopy(readOpenLayout())).toBe(false);
    });
  });

  describe('saving the open layout', () => {
    const writes = vi.mocked(saveLayoutWithMetadata);
    beforeEach(() => {
      writes.mockReset();
      writes.mockImplementation((_id, _layout, library) => Promise.resolve(savedTo(library)));
    });

    it('writes nothing until somebody edits it, and nothing more once it is saved', async () => {
      openStored('opened');
      expect(await saveOpenLayout()).toEqual(ok(undefined));
      expect(writes).not.toHaveBeenCalled();

      layoutCommands.setName('edited');
      await saveOpenLayout();
      await saveOpenLayout();
      expect(writes.mock.calls.map(([, layout]) => layout.name)).toEqual(['edited']);
    });

    it('writes the opened copy again after a failed write of an edit', async () => {
      const opened = openStored('opened');
      layoutCommands.setName('edited');
      writes.mockResolvedValueOnce(err(storageQuotaExceeded()));
      expect(isErr(await saveOpenLayout())).toBe(true);

      useLayoutStore.setState({ layout: opened });
      await saveOpenLayout();
      expect(writes).toHaveBeenLastCalledWith('opened', opened, expect.anything());
      expect(isStoredCopy(readOpenLayout())).toBe(true);
    });
  });

  describe('leaving the open layout', () => {
    const saved: string[] = [];
    beforeEach(() => {
      saved.length = 0;
      vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, layout, library) => {
        saved.push(layout.name);
        return Promise.resolve(savedTo(library));
      });
    });

    it('saves an edit made while it saved, then leaves in the same task as the last check', async () => {
      open('kept');
      const edited = { ...useLayoutStore.getState().layout, name: 'Edited' };
      vi.mocked(saveLayoutWithMetadata).mockImplementationOnce((_id, layout, library) => {
        saved.push(layout.name);
        useLayoutStore.setState({ layout: edited });
        return Promise.resolve(savedTo(library));
      });
      const leave = vi.fn(() => {
        expect(useLayoutStore.getState().layout).toBe(edited);
      });
      expect(await leaveOpenLayout(leave)).toEqual(ok(undefined));
      expect(saved).toEqual([createDefaultLayout().name, 'Edited']);
      expect(leave).toHaveBeenCalledOnce();
      expect(useLibraryStore.getState().library).toBeDefined();
    });

    it('stays on the layout when the save fails', async () => {
      open('kept');
      vi.mocked(saveLayoutWithMetadata).mockResolvedValueOnce(err(storageQuotaExceeded()));
      const leave = vi.fn();
      expect(isErr(await leaveOpenLayout(leave))).toBe(true);
      expect(leave).not.toHaveBeenCalled();
    });

    it('stays when the layout does not stop changing', async () => {
      open('kept');
      vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, layout, library) => {
        useLayoutStore.setState({ layout: { ...layout, name: `${layout.name}+` } });
        return Promise.resolve(savedTo(library));
      });
      const leave = vi.fn();
      expect(isErr(await leaveOpenLayout(leave))).toBe(true);
      expect(leave).not.toHaveBeenCalled();
    });

    it('leaves an unedited copy that sync pulled without a save, so the pull stays newest', async () => {
      open('kept');
      notePulledCopy('kept', Date.now() + 60_000, useLayoutStore.getState().layout);
      const leave = vi.fn();
      expect(await leaveOpenLayout(leave)).toEqual(ok(undefined));
      expect(saved).toEqual([]);
      expect(leave).toHaveBeenCalledOnce();
    });

    it('leaves a layout that nobody edited since it opened without a save', async () => {
      openStored('opened');
      const leave = vi.fn();
      expect(await leaveOpenLayout(leave)).toEqual(ok(undefined));
      expect(saved).toEqual([]);
      expect(leave).toHaveBeenCalledOnce();
    });

    it('leaves a shared preview without a save', async () => {
      useLayoutStore.getState().importLayout(createDefaultLayout(), SHARED_PREVIEW_ID, 'init');
      const leave = vi.fn();
      expect(await leaveOpenLayout(leave)).toEqual(ok(undefined));
      expect(saved).toEqual([]);
      expect(leave).toHaveBeenCalledOnce();
    });
  });
});
