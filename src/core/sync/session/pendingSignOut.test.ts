// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signOutMock = vi.fn<(only?: SessionUser) => Promise<void>>();
const getMeMock = vi.fn<() => Promise<SessionUser | null>>();
vi.mock('./sessionApi', () => ({
  signOut: (only?: SessionUser) => signOutMock(only),
  getMe: () => getMeMock(),
}));

import { _resetAppDataCleared, beginDataClear, endDataClear } from '@/core/storage/dataCleared';
import { noteWipe, withdrawWipe } from '@/core/storage/pendingWipe';
import {
  endNotedSession,
  endSession,
  noteSignOut,
  stopSendingLastChanges,
  unlessSignedOut,
  whileSendingLastChanges,
  withdrawSignOut,
} from './pendingSignOut';
import type { SessionUser } from './sessionApi';

const pending = (): string | null => localStorage.getItem('gflt-pending-sign-out');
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

  it('names the session, because another tab can sign in before the request', async () => {
    await endSession(USER);
    expect(signOutMock).toHaveBeenCalledWith(USER);
  });
});

describe('a sign-out that still wipes this device', () => {
  it('leaves the session in use, also when the wipe then fails', async () => {
    beginDataClear(false);
    noteSignOut(USER);
    expect(await unlessSignedOut(USER)).toBe(USER);
    endDataClear(false);
    withdrawSignOut(USER);
    expect(await unlessSignedOut(USER)).toBe(USER);
    expect(signOutMock).not.toHaveBeenCalled();
    _resetAppDataCleared();
  });

  it('leaves the session in use while the wipe waits for its turn', async () => {
    const asked = noteWipe();
    noteSignOut(USER);
    expect(await unlessSignedOut(USER)).toBe(USER);
    expect(signOutMock).not.toHaveBeenCalled();

    withdrawWipe(asked);
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(signOutMock).toHaveBeenCalledOnce();
  });
});

describe('a start that cannot finish the wipe of a sign-out', () => {
  beforeEach(() => {
    noteWipe();
  });

  it('ends the session all the same', async () => {
    noteSignOut(USER);
    getMeMock.mockResolvedValue(USER);
    await endNotedSession();
    expect(signOutMock).toHaveBeenCalledExactlyOnceWith(USER);
    expect(pending()).toBeNull();
  });

  it('leaves a later sign-in alone', async () => {
    noteSignOut(USER);
    getMeMock.mockResolvedValue({ ...USER, signedInAt: 200 });
    await endNotedSession();
    expect(signOutMock).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
  });

  it('keeps the note while the server does not answer', async () => {
    noteSignOut(USER);
    getMeMock.mockRejectedValue(new Error('offline'));
    await endNotedSession();
    expect(pending()).toBe('u1:100');
  });

  it('asks nothing after a discard, which keeps the session', async () => {
    getMeMock.mockReset();
    await endNotedSession();
    expect(getMeMock).not.toHaveBeenCalled();
  });
});

describe('a sign-out that failed on the server', () => {
  beforeEach(async () => {
    signOutMock.mockRejectedValueOnce(new Error('offline'));
    await expect(endSession(USER)).rejects.toThrow('offline');
  });

  it('is finished by the next check, which gives no user', async () => {
    expect(await unlessSignedOut(USER)).toBeNull();
    await vi.waitFor(() => expect(pending()).toBeNull());
    expect(signOutMock).toHaveBeenCalledTimes(2);
    // The answer can be old, and the cookie then belongs to a newer sign-in.
    expect(signOutMock).toHaveBeenLastCalledWith(USER);
    expect(await unlessSignedOut(null)).toBeNull();
    expect(signOutMock).toHaveBeenCalledTimes(2);
  });

  it('is tried again for as long as it fails', async () => {
    signOutMock.mockRejectedValue(new Error('offline'));
    expect(await unlessSignedOut(USER)).toBeNull();
    await Promise.resolve();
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
  signOutMock.mockReturnValue(new Promise(() => undefined));
  void endSession(USER);
  expect(await unlessSignedOut(USER)).toBeNull();
});

it.each([
  ['a sign-out', () => endSession(USER)],
  ['a retry', () => unlessSignedOut(USER)],
])('%s that ends late leaves the note of a newer one', async (_title, run) => {
  noteSignOut(USER);
  let answer = (): void => undefined;
  signOutMock.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  const ended = run();
  noteSignOut({ ...USER, userId: 'u2' });
  answer();
  await ended;
  await Promise.resolve();
  expect(pending()).toBe('u2:100');
});

it('leaves the note of a newer sign-out that came before its request', async () => {
  noteSignOut({ ...USER, userId: 'u2' });
  await endSession(USER);
  expect(pending()).toBe('u2:100');
});

it('is withdrawn when the sign-out stops before it reaches the server', () => {
  noteSignOut(USER);
  withdrawSignOut({ ...USER, userId: 'u2' });
  expect(pending()).toBe('u1:100');
  withdrawSignOut(USER);
  expect(pending()).toBeNull();
});

describe('a sign-out that still sends the last changes', () => {
  beforeEach(() => {
    const held: { name: string; steal: () => void }[] = [];
    const request = (name: string, { steal }: LockOptions, run: () => Promise<unknown>) =>
      new Promise((resolve, reject) => {
        if (steal) for (const lock of held.splice(0)) lock.steal();
        const lock = { name, steal: () => reject(new DOMException('stolen', 'AbortError')) };
        held.push(lock);
        const giveBack = (): void =>
          void held.splice(0, held.length, ...held.filter((l) => l !== lock));
        run().finally(giveBack).then(resolve, reject);
      });
    vi.stubGlobal('navigator', { locks: { request, query: () => Promise.resolve({ held }) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps its session from the other tabs until it ends or its page is gone', async () => {
    let sent = (): void => undefined;
    const signingOut = whileSendingLastChanges(async () => {
      noteSignOut(USER);
      await new Promise<void>((resolve) => {
        sent = resolve;
      });
    });
    expect(await unlessSignedOut(USER)).toBe(USER);
    expect(signOutMock).not.toHaveBeenCalled();
    expect(pending()).toBe('u1:100');

    sent();
    await signingOut;
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(signOutMock).toHaveBeenCalledExactlyOnceWith(USER);
  });

  it('keeps it no longer once a wipe has begun, also when its page is asleep', async () => {
    let wakeUp = (): void => undefined;
    const signingOut = whileSendingLastChanges(async () => {
      noteSignOut(USER);
      await new Promise<void>((resolve) => {
        wakeUp = resolve;
      });
      return 'kept';
    });
    await stopSendingLastChanges();
    expect(await unlessSignedOut(USER)).toBeNull();
    expect(signOutMock).toHaveBeenCalledExactlyOnceWith(USER);

    wakeUp();
    expect(await signingOut).toBe('kept');
  });
});
