import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { loadAuthReturnPath } from '@/shared/utils/communityReturnPath';
import { ConnectPage } from './ConnectPage';

const REQUEST = 'a'.repeat(43);
const DETAILS = {
  clientName: 'Desk Helper',
  clientHost: 'helper.example',
  redirectTarget: 'helper.example',
  scopes: ['library:read', 'library:write'],
};

const fetchMock = vi.fn<typeof fetch>();
const navigate = vi.fn<(url: string) => void>();

function answerWith(status: number, body: unknown = {}): void {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

function sentBody(call: number): unknown {
  const body = fetchMock.mock.calls[call]?.[1]?.body;
  return typeof body === 'string' ? JSON.parse(body) : null;
}

function open(search: string, status: 'authenticated' | 'anonymous' = 'authenticated'): void {
  window.history.replaceState(null, '', `/connect${search}`);
  useSessionStore.setState({ status, user: null });
  render(<ConnectPage navigate={navigate} />);
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  navigate.mockReset();
  window.history.replaceState(null, '', '/');
  useSessionStore.setState({ status: 'unknown', user: null });
});

describe('ConnectPage', () => {
  it('shows who asks, from where, for what, and where the answer goes', async () => {
    answerWith(200, DETAILS);
    open(`?request=${REQUEST}`);

    expect(await screen.findByText(/Desk Helper wants to use/)).toBeInTheDocument();
    expect(screen.getByText(/comes from helper\.example/)).toBeInTheDocument();
    expect(screen.getByText('See your saved layouts and bin designs')).toBeInTheDocument();
    expect(screen.getByText(/Save new layouts, bin designs and cutouts/)).toBeInTheDocument();
    expect(screen.getByText(/sends you to helper\.example/)).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/oauth/consent?request=${REQUEST}`);
  });

  it('sends the approval with the CSRF header and follows the redirect', async () => {
    answerWith(200, DETAILS);
    answerWith(200, { redirectTo: 'https://helper.example/cb?code=1' });
    open(`?request=${REQUEST}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('https://helper.example/cb?code=1'));
    const init = fetchMock.mock.calls[1]?.[1];
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('X-Requested-With')).toBe('gflt');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(1)).toEqual({ request: REQUEST, approve: true, optIn: [] });
  });

  describe('with a scope that the maker turns on', () => {
    const EDIT = {
      ...DETAILS,
      scopes: ['library:read', 'library:write', 'library:edit'],
      optional: ['library:edit'],
    };
    const edit = () =>
      screen.findByRole('checkbox', { name: /Change, rename and delete your saved layouts/ });

    it('shows it as a choice that starts off, apart from the scopes that come with Allow', async () => {
      answerWith(200, EDIT);
      open(`?request=${REQUEST}`);

      expect(await edit()).not.toBeChecked();
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.getByText(/With this off, it sends each change/)).toBeInTheDocument();
    });

    it('leaves it out of the answer until the maker turns it on', async () => {
      answerWith(200, EDIT);
      answerWith(200, { redirectTo: 'https://helper.example/cb?code=1' });
      open(`?request=${REQUEST}`);

      await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));

      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(sentBody(1)).toEqual({ request: REQUEST, approve: true, optIn: [] });
    });

    it('sends it with the answer when the maker turns it on, and not after the maker turns it off again', async () => {
      answerWith(200, EDIT);
      answerWith(500);
      answerWith(200, { redirectTo: 'https://helper.example/cb?code=1' });
      open(`?request=${REQUEST}`);

      await userEvent.click(await edit());
      await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
      await waitFor(() =>
        expect(sentBody(1)).toEqual({ request: REQUEST, approve: true, optIn: ['library:edit'] })
      );

      await userEvent.click(await edit());
      await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(sentBody(2)).toEqual({ request: REQUEST, approve: true, optIn: [] });
    });

    it('does not say what happens with it off when the assistant cannot send changes', async () => {
      answerWith(200, { ...EDIT, scopes: ['library:read', 'library:edit'] });
      open(`?request=${REQUEST}`);

      await edit();
      expect(screen.queryByText(/With this off/)).not.toBeInTheDocument();
    });

    it('keeps Allow off while the answer would give nothing', async () => {
      answerWith(200, { ...EDIT, scopes: ['library:edit'] });
      open(`?request=${REQUEST}`);

      const box = await edit();
      expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
      expect(screen.queryByText('It can:')).not.toBeInTheDocument();
      await userEvent.click(box);
      expect(screen.getByRole('button', { name: 'Allow' })).toBeEnabled();
    });
  });

  it('sends a denial as approve false', async () => {
    answerWith(200, DETAILS);
    answerWith(200, { redirectTo: 'https://helper.example/cb?error=access_denied' });
    open(`?request=${REQUEST}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Deny' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(sentBody(1)).toEqual({ request: REQUEST, approve: false });
  });

  it('asks a signed-out maker to sign in, and saves the way back', async () => {
    open(`?request=${REQUEST}`, 'anonymous');

    expect(screen.getByText('Sign in to answer this request.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with GitHub' }));

    expect(navigate).toHaveBeenCalledWith('/api/auth/login/github');
    expect(loadAuthReturnPath()).toBe(`/connect?request=${REQUEST}`);
  });

  it('asks for sign-in when the server says the session ended', async () => {
    answerWith(401);
    open(`?request=${REQUEST}`);

    expect(await screen.findByText('Sign in to answer this request.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
  });

  it('says a request is closed when the server does not know it', async () => {
    answerWith(404);
    open(`?request=${REQUEST}`);

    expect(await screen.findByText(/no longer open/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
  });

  it('does not ask the server about a malformed request id', () => {
    open('?request=../../x');

    expect(screen.getByText(/no longer open/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets the maker send the answer again after a failure', async () => {
    answerWith(200, DETAILS);
    answerWith(500);
    open(`?request=${REQUEST}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));

    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();

    answerWith(200, { redirectTo: 'https://helper.example/cb?code=2' });
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('https://helper.example/cb?code=2'));
  });

  it.each([
    ['invalid_client', /could not identify the assistant/],
    ['invalid_redirect', /return address that it did not register/],
    ['rate_limited', /Too many requests/],
    ['unavailable', /not available at this time/],
    ['something_new', /Something went wrong/],
  ])('explains the %s error from the authorize endpoint', (code, text) => {
    open(`?error=${code}`);

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows an unknown scope as its raw name', async () => {
    answerWith(200, { ...DETAILS, scopes: ['library:other'] });
    open(`?request=${REQUEST}`);

    expect(await screen.findByText('library:other')).toBeInTheDocument();
  });
});
