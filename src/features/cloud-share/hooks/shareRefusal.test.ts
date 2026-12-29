import { beforeEach, describe, expect, it } from 'vitest';
import {
  apiContentBlocked,
  apiNotFound,
  apiUnauthorized,
  apiValidationError,
  type ApiError,
} from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { refusalOf } from '@/features/cloud-share/hooks/shareRefusal';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

beforeEach(resetAllStores);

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
    const layout = createTestLayout({ name: 'Garage' });
    refusalOf({ shareId: 's', deleteToken: 't', layout, openLayout: () => layout }).refused(error);
    expect(useToastStore.getState().toasts.map(({ message, type }) => [message, type])).toEqual([
      [`The share link for "Garage" did not update. ${reason}`, 'error'],
    ]);
  });
});
