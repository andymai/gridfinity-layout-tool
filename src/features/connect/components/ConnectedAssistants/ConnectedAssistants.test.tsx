import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { ConnectedAssistants } from './ConnectedAssistants';

const HELPER = {
  id: 'a'.repeat(32),
  clientName: 'Desk Helper',
  clientHost: 'helper.example',
  scopes: ['library:read', 'library:write'],
  createdAt: Date.UTC(2026, 10, 3, 12),
};
const OTHER = { ...HELPER, id: 'b'.repeat(32), clientName: 'Shop Bot', scopes: ['other:scope'] };

const fetchMock = vi.fn<typeof fetch>();

function answerWith(status: number, body?: unknown): void {
  fetchMock.mockResolvedValueOnce(
    new Response(body === undefined ? null : JSON.stringify(body), { status })
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  resetAllStores();
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('ConnectedAssistants', () => {
  it('lists each assistant with its host and what it can do', async () => {
    answerWith(200, { grants: [HELPER, OTHER] });
    render(<ConnectedAssistants />);
    expect(await screen.findByText('Desk Helper')).toBeInTheDocument();
    expect(screen.getByText('Shop Bot')).toBeInTheDocument();
    expect(screen.getAllByText(/helper\.example/)).toHaveLength(2);
    expect(screen.getByText('See your saved layouts and bin designs')).toBeInTheDocument();
    expect(screen.getByText('other:scope')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toEqual(expect.stringContaining('/api/oauth/grants'));
  });

  it.each([
    ['the account has no assistant', 200, { grants: [] }],
    ['the read fails', 503, {}],
    ['the answer has another shape', 200, { grants: [{ id: 1 }] }],
  ])('shows nothing when %s', async (_name, status, body) => {
    answerWith(status, body);
    const { container } = render(<ConnectedAssistants />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('ends the access of one assistant and takes it off the list', async () => {
    answerWith(200, { grants: [HELPER, OTHER] });
    render(<ConnectedAssistants />);
    answerWith(204);
    await userEvent.click(
      await screen.findByRole('button', { name: 'End access for Desk Helper' })
    );
    await waitFor(() => expect(screen.queryByText('Desk Helper')).not.toBeInTheDocument());
    expect(screen.getByText('Shop Bot')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toEqual(expect.stringContaining(`/api/oauth/grants?id=${HELPER.id}`));
    expect(init?.method).toBe('DELETE');
  });

  it('takes an assistant off the list when its access is gone already', async () => {
    answerWith(200, { grants: [HELPER] });
    const { container } = render(<ConnectedAssistants />);
    answerWith(404, {});
    await userEvent.click(
      await screen.findByRole('button', { name: 'End access for Desk Helper' })
    );
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('keeps the assistant and shows an error when the server refuses', async () => {
    answerWith(200, { grants: [HELPER] });
    render(<ConnectedAssistants />);
    answerWith(500, {});
    await userEvent.click(
      await screen.findByRole('button', { name: 'End access for Desk Helper' })
    );
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error'])
    );
    expect(screen.getByText('Desk Helper')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End access for Desk Helper' })).toBeEnabled();
  });
});
