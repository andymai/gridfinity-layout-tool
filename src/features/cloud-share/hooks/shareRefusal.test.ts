import { beforeEach, describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import {
  apiContentBlocked,
  apiNotFound,
  apiUnauthorized,
  apiValidationError,
  err,
  type ApiError,
} from '@/core/result';
import { saveLayoutAsync } from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { baseplateDesignId, gridUnits, layoutId } from '@/core/types';
import type { Layout } from '@/core/types';
import { refusalOf } from '@/features/cloud-share/hooks/shareRefusal';
import {
  __resetShareUploadsForTests,
  queueShareUpload,
} from '@/features/cloud-share/utils/shareUploads';
import {
  createTestBin,
  createTestLayout,
  createTestLibrary,
  expectOk,
  resetAllStores,
} from '@/test/testUtils';

const LAYOUT_ID = layoutId('garage');
const SHARE = { id: 'share', deleteToken: 'token' };
const layout = createTestLayout({ name: 'Garage' });

function hold(deleteToken: string): void {
  const library = createTestLibrary(LAYOUT_ID);
  useLibraryStore.setState({
    library: {
      ...library,
      entries: library.entries.map((entry) => ({
        ...entry,
        cloudShare: { ...SHARE, deleteToken, sharedAt: 0, permission: 'view' as const },
      })),
    },
  });
}

function open(shown: Layout, id = LAYOUT_ID): void {
  useLayoutStore.setState({ layout: shown, activeLayoutId: id });
}

function roomWithOldBaseplate(): Layout {
  return {
    ...layout,
    baseplateParams: { magnetHoles: true, magnetDiameter: 6, magnetDepth: 2 } as NonNullable<
      Layout['baseplateParams']
    >,
  };
}

async function refuse(refused: Layout): Promise<void> {
  queueShareUpload(SHARE.id, {
    ...refusalOf(refused, SHARE),
    key: 'refused',
    send: () => Promise.resolve(err(apiValidationError())),
    record: () => undefined,
    current: () => true,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
}

beforeEach(async () => {
  __resetShareUploadsForTests();
  await clearAllData();
  resetAllStores();
  hold(SHARE.deleteToken);
  open(layout);
});

describe('refusalOf', () => {
  it.each<[ApiError, string]>([
    [apiNotFound(), 'Share was deleted. Create a new share instead.'],
    [apiUnauthorized(), 'Unable to update share. Create a new share instead.'],
    [
      apiContentBlocked(['binLabel']),
      "A bin label has a link or other text that can't be shared. Change it and try again.",
    ],
    [apiValidationError(), 'Invalid data'],
  ])('names the cause of $code', (error, reason) => {
    refusalOf(layout, SHARE).refused(error);
    expect(useToastStore.getState().toasts.map(({ message, type }) => [message, type])).toEqual([
      [`The share link for "Garage" did not update. ${reason}`, 'error'],
    ]);
  });

  it('keeps the message of each link', () => {
    refusalOf(layout, SHARE).refused(apiNotFound());
    refusalOf({ ...layout, name: 'Kitchen' }, { ...SHARE, id: 'other' }).refused(apiNotFound());
    expect(useToastStore.getState().toasts).toHaveLength(2);
  });

  it('does not stand after the owner makes the link again', async () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    expect(await refusalStands()).toBe(true);
    hold('new-token');
    expect(await refusalStands()).toBe(false);
  });

  it('stands after a change that the link does not store', async () => {
    const { content, refusalStands } = refusalOf(layout, SHARE);
    const switched = { ...layout, activeBaseplateId: baseplateDesignId('plate') };
    open(switched);
    expect(await refusalStands()).toBe(true);
    expect(refusalOf(switched, SHARE).content()).toBe(content());
  });

  it('does not stand after a change in the stash', async () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    open({ ...layout, bins: [createTestBin({ layerId: STAGING_ID })] });
    expect(await refusalStands()).toBe(false);
  });

  it('stands while another layout is open', async () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    open(createTestLayout({ name: 'Kitchen' }), layoutId('kitchen'));
    expect(await refusalStands()).toBe(true);
  });

  it('tells the owner of a room whose baseplate settings have the old format', async () => {
    const room = roomWithOldBaseplate();
    useLayoutStore.getState().importLayout(room, LAYOUT_ID, 'remote');
    const { baseplateParams } = useLayoutStore.getState().layout;
    expect(baseplateParams).not.toEqual(room.baseplateParams);

    await refuse(room);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('has the same content for a room and for the editor copy of it', () => {
    const room = roomWithOldBaseplate();
    useLayoutStore.getState().importLayout(room, LAYOUT_ID, 'remote');
    expect(refusalOf(useLayoutStore.getState().layout, SHARE).content()).toBe(
      refusalOf(room, SHARE).content()
    );
  });

  describe('after the owner opened another layout', () => {
    const large = createTestBin({ layerId: STAGING_ID, width: gridUnits(60) });
    const refused = { ...layout, bins: [large] };

    async function store(stored: Layout): Promise<void> {
      expectOk(await saveLayoutAsync(LAYOUT_ID, stored));
      open(createTestLayout({ name: 'Kitchen' }), layoutId('kitchen'));
    }

    it('names no bin that the owner removed first', async () => {
      await store(layout);
      await refuse(refused);
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('names a bin that the stored layout still has', async () => {
      await store(refused);
      await refuse(refused);
      expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
        'The share link for "Garage" did not update. A bin has a side over 50 units. Make it smaller or delete it.',
      ]);
    });

    it('stands for a room layout that storage migrates', async () => {
      const { heightUnitMm: _unit, ...old } = roomWithOldBaseplate();
      const room = old as Layout;
      await store(room);
      expect(await refusalOf(room, SHARE).refusalStands()).toBe(true);
    });

    it('does not stand when the owner came back and removed the bin during the read', async () => {
      await store(refused);
      const answer = refusalOf(refused, SHARE).refusalStands();
      open(layout);
      expect(await answer).toBe(false);
    });
  });
});
