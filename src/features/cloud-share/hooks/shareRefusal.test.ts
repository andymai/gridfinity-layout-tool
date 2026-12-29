import { beforeEach, describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import {
  apiContentBlocked,
  apiNotFound,
  apiUnauthorized,
  apiValidationError,
  type ApiError,
} from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { baseplateDesignId, layoutId } from '@/core/types';
import type { Layout } from '@/core/types';
import { refusalOf } from '@/features/cloud-share/hooks/shareRefusal';
import {
  createTestBin,
  createTestLayout,
  createTestLibrary,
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

beforeEach(() => {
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

  it('does not stand after the owner makes the link again', () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    expect(refusalStands()).toBe(true);
    hold('new-token');
    expect(refusalStands()).toBe(false);
  });

  it('stands after a change that the link does not store', () => {
    const { content, refusalStands } = refusalOf(layout, SHARE);
    const switched = { ...layout, activeBaseplateId: baseplateDesignId('plate') };
    open(switched);
    expect(refusalStands()).toBe(true);
    expect(refusalOf(switched, SHARE).content()).toBe(content());
  });

  it('does not stand after a change in the stash', () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    open({ ...layout, bins: [createTestBin({ layerId: STAGING_ID })] });
    expect(refusalStands()).toBe(false);
  });

  it('stands while another layout is open', () => {
    const { refusalStands } = refusalOf(layout, SHARE);
    open(createTestLayout({ name: 'Kitchen' }), layoutId('kitchen'));
    expect(refusalStands()).toBe(true);
  });
});
