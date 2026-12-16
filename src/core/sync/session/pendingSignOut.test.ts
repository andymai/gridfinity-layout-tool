// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const signOutMock = vi.fn<(only?: SessionUser) => Promise<void>>();
vi.mock('./sessionApi', () => ({ signOut: (only?: SessionUser) => signOutMock(only) }));

import { endSession, unlessSignedOut } from './pendingSignOut';
import type { SessionUser } from './sessionApi';

const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 100 };

beforeEach(() => {
  localStorage.clear();
  signOutMock.mockReset().mockResolvedValue(undefined);
});

describe('a sign-out that the server confirmed', () => {
  it('leaves nothing to finish', async () => {
    await endSession(USER);
    expect(await unlessSignedOut(USER)).toBe(USER);
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });
});

describe('a sign-out that failed on the server', () => {
  beforeEach(async () => {
    signOutMock.mockRejectedValueOnce(new Error('offline'));
    await expect(endSession(USER)).rejects.toThrow('offline');
  });

  it('is finished by the next check, which gives no user', async () => {
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(signOutMock).toHaveBeenCalledTimes(2);
    // The answer can be old, and the cookie then belongs to a newer sign-in.
    expect(signOutMock).toHaveBeenLastCalledWith(USER);
    expect(await unlessSignedOut(null)).toBeNull();
    expect(signOutMock).toHaveBeenCalledTimes(2);
  });

  it('is tried again for as long as it fails', async () => {
    signOutMock.mockRejectedValue(new Error('offline'));
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(signOutMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['the same person signed in again', { ...USER, signedInAt: 200 }],
    ['another person signed in', { ...USER, userId: 'u2' }],
  ])('does not end the session when %s', async (_title, user) => {
    expect(await unlessSignedOut(user)).toBe(user);
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });
});

it('is noted before the server answers, so a tab that starts meanwhile stays signed out', async () => {
  signOutMock.mockReturnValueOnce(new Promise(() => undefined));
  void endSession(USER);
  expect(await unlessSignedOut(USER)).toBeNull();
});
