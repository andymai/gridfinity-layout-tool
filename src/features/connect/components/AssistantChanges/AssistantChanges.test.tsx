import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { AssistantChanges } from './AssistantChanges';

const sync = vi.hoisted(() => ({
  waiting: [] as { kind: string; id: string }[],
  flushNow: vi.fn(async () => undefined),
  getPendingEntries: vi.fn(() => Promise.resolve(sync.waiting)),
  onEngineEvent: vi.fn(() => () => undefined),
  pullServerChanges: vi.fn(async () => undefined),
}));

vi.mock('@/core/sync/engine', () => sync);

function version(n: number, more: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `${String(n).padStart(8, '0')}-2222-3333-4444-555555555555`,
    kind: 'layout',
    itemId: 'aaaaaaaa-2222-3333-4444-555555555555',
    name: `Drawer ${n}`,
    cause: 'change',
    by: 'Claude',
    createdAt: Date.UTC(2026, 10, 3, 12, n),
    ...more,
  };
}

const CHANGED = version(1, { name: 'Bench drawer', note: 'Add a layer for the long tools' });
const DELETED = version(2, { name: 'Old drawer', cause: 'delete' });
const RESTORED = version(3, { kind: 'design', name: 'Screw bin', cause: 'restore' });
const BY_MAKER = version(4, {
  kind: 'design',
  name: 'Hook bin',
  cause: 'restore',
  by: 'the maker, in the app',
});

const fetchMock = vi.fn<typeof fetch>();

function answerWith(status: number, body?: unknown): void {
  fetchMock.mockResolvedValueOnce(
    new Response(body === undefined ? null : JSON.stringify(body), { status })
  );
}

function listed(...versions: unknown[]): void {
  answerWith(200, { versions, keptDays: 30 });
}

function toasts(): Array<{ message: string; type?: string }> {
  return useToastStore.getState().toasts.map(({ message, type }) => ({ message, type }));
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  resetAllStores();
  sync.waiting = [];
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('AssistantChanges', () => {
  it('lists each kept copy with its item, its cause, its summary and its moment', async () => {
    listed(CHANGED, DELETED, RESTORED, BY_MAKER, { id: 'unreadable' });
    render(<AssistantChanges />);

    const changed = (await screen.findByText('Layout: Bench drawer')).closest('li');
    if (changed === null) throw new Error('The row is not in a list.');
    expect(within(changed).getByText('Before Claude changed it')).toBeInTheDocument();
    expect(within(changed).getByText('Add a layer for the long tools')).toBeInTheDocument();
    expect(within(changed).getByText(/^Kept on .*2026/)).toBeInTheDocument();

    expect(screen.getByText('Layout: Old drawer')).toBeInTheDocument();
    expect(screen.getByText('Before Claude deleted it')).toBeInTheDocument();
    expect(screen.getByText('Bin design: Screw bin')).toBeInTheDocument();
    expect(screen.getByText('Before Claude restored an older copy')).toBeInTheDocument();
    expect(screen.getByText('Bin design: Hook bin')).toBeInTheDocument();
    expect(screen.getByText('Before you restored an older copy')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText(/we keep a copy for 30 days/)).toBeInTheDocument();
  });

  it.each([
    ['the account has no kept copy', 200, { versions: [], keptDays: 30 }],
    ['the list is not available', 503, undefined],
  ])('shows nothing when %s', async (_name, status, body) => {
    answerWith(status, body);
    const { container } = render(<AssistantChanges />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('shows five copies at first, and all of them on request', async () => {
    listed(...[1, 2, 3, 4, 5, 6, 7].map((n) => version(n)));
    render(<AssistantChanges />);

    await screen.findByText('Layout: Drawer 1');
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });

  it('restores a copy, tells the maker, and reads the list again', async () => {
    listed(CHANGED);
    render(<AssistantChanges />);
    const restore = await screen.findByRole('button', {
      name: /^Restore the copy of Bench drawer from .*2026/,
    });

    answerWith(200, { kind: 'layout', itemId: CHANGED.itemId, name: 'Bench drawer' });
    listed(
      version(5, { name: 'Bench drawer', cause: 'restore', by: 'the maker, in the app' }),
      CHANGED
    );
    await userEvent.click(restore);

    expect(await screen.findByText('Before you restored an older copy')).toBeInTheDocument();
    expect(toasts()).toEqual([{ message: 'Restored Bench drawer.', type: 'success' }]);
    const [, init] = fetchMock.mock.calls[1] ?? [];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ id: CHANGED.id }));
    expect(sync.flushNow).toHaveBeenCalledTimes(1);
    expect(sync.pullServerChanges).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, { reason: 'refused', detail: 'same' }, 'Bench drawer already matches this copy.'],
    [
      409,
      { reason: 'refused', detail: 'settings' },
      'The settings of this bin design changed after this copy, so we cannot put it back.',
    ],
    [409, { reason: 'changed' }, 'The item changed during the restore. Try again.'],
    [
      409,
      { reason: 'quota' },
      'Your account has no room for this item. Delete one, then try again.',
    ],
    [404, { reason: 'gone' }, 'We no longer keep this copy.'],
    [503, { reason: 'unavailable' }, 'We could not restore the copy. Try again.'],
  ])('tells the maker why a restore did not go through (%i %o)', async (status, body, message) => {
    listed(CHANGED);
    render(<AssistantChanges />);
    const restore = await screen.findByRole('button', { name: /^Restore the copy of/ });

    answerWith(status, body);
    listed(CHANGED);
    await userEvent.click(restore);

    const type = 'detail' in body && body.detail === 'same' ? 'info' : 'error';
    await waitFor(() => expect(toasts()).toEqual([{ message, type }]));
    expect(sync.pullServerChanges).not.toHaveBeenCalled();
    await waitFor(() => expect(restore).toBeEnabled());
  });

  it('restores nothing while a change to the item waits on this device', async () => {
    listed(CHANGED);
    render(<AssistantChanges />);
    const restore = await screen.findByRole('button', { name: /^Restore the copy of/ });

    sync.waiting = [{ kind: 'layouts', id: String(CHANGED.itemId) }];
    listed(CHANGED);
    await userEvent.click(restore);

    await waitFor(() =>
      expect(toasts()).toEqual([
        {
          message:
            'A change to Bench drawer on this device did not reach the server yet. Try again in a moment.',
          type: 'error',
        },
      ])
    );
    expect(fetchMock.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
  });

  it('takes a copy that is gone out of the list', async () => {
    listed(CHANGED, DELETED);
    render(<AssistantChanges />);
    const restore = await screen.findByRole('button', {
      name: /^Restore the copy of Bench drawer/,
    });

    answerWith(404, { reason: 'gone' });
    listed(DELETED);
    await userEvent.click(restore);

    await waitFor(() => expect(screen.queryByText('Layout: Bench drawer')).not.toBeInTheDocument());
    expect(screen.getByText('Layout: Old drawer')).toBeInTheDocument();
  });

  it('keeps the list when the read after a restore fails', async () => {
    listed(CHANGED);
    render(<AssistantChanges />);
    const restore = await screen.findByRole('button', { name: /^Restore the copy of/ });

    answerWith(200, { kind: 'layout', itemId: CHANGED.itemId, name: 'Bench drawer' });
    answerWith(503);
    await userEvent.click(restore);

    await waitFor(() => expect(restore).toBeEnabled());
    expect(screen.getByText('Layout: Bench drawer')).toBeInTheDocument();
  });

  it('lets one restore run at a time', async () => {
    listed(CHANGED, DELETED);
    render(<AssistantChanges />);
    const [first, second] = await screen.findAllByRole('button', { name: /^Restore the copy of/ });
    if (first === undefined || second === undefined) throw new Error('Two rows are necessary.');

    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      })
    );
    await userEvent.click(first);
    await waitFor(() => expect(second).toBeDisabled());
    expect(first).toBeDisabled();

    listed(CHANGED, DELETED);
    answer(new Response(JSON.stringify({ kind: 'layout', itemId: 'x', name: 'Bench drawer' })));
    await waitFor(() => expect(second).toBeEnabled());
  });
});
