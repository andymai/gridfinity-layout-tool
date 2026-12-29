import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { restoreSharedDesigns } from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import { runClaim } from '@/core/sync/claim';
import type { ClaimResult } from '@/core/sync/claim';
import { flushNow, start, stop } from '@/core/sync/engine';
import { clearLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { clearAll, getAll } from '@/core/sync/outbox';
import { syncPutBody } from '@/core/sync/payloadKey';
import { pullNow } from '@/core/sync/poller';
import { pullState, resetPullState } from '@/core/sync/pullState';
import { useSessionStore } from '@/core/sync/session/useSession';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import {
  clearDesigns,
  loadDesign,
  updateDesignName,
  updateDesignTags,
} from '@/features/bin-designer/storage/DesignerStorage';
import { designStoreAdapter } from '@/features/bin-designer/storage/designStoreAdapter';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const YESTERDAY = Date.now() - 86_400_000;
const LAPTOP = 'Edited on the laptop';
const USER = { userId: 'ann', email: 'ann@example.com', provider: 'google' } as const;

type Envelope = Record<string, unknown> & { modifiedAt: number };

let account: Map<string, Envelope>;
let puts: string[];
let failing: (path: string) => boolean;
let isFileLost: boolean;

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.replace('/api/sync/', '');
  if (failing(path)) return new Response(null, { status: 503 });
  if (path === 'manifest') {
    const designs = Object.fromEntries(
      [...account].map(([id, { modifiedAt }]) => [id, { modifiedAt, sizeBytes: 1 }])
    );
    return Response.json({ designs, indexUpdatedAt: 1 });
  }
  const id = path.replace('designs/', '');
  if (init.method === 'PUT') {
    puts.push(id);
    account.set(id, JSON.parse(init.body as string) as Envelope);
    return new Response(null, { status: 204 });
  }
  const envelope = isFileLost ? undefined : account.get(id);
  return envelope ? Response.json({ envelope }) : new Response(null, { status: 404 });
}

async function openLink(): Promise<DesignId> {
  const base = createTestLayout();
  const bin = createTestBin({ layerId: base.layers[0].id, linkedDesignId: designId('cup') });
  const { designIds } = await restoreSharedDesigns('AbCdEf123456', { ...base, bins: [bin] }, [
    { id: 'cup', name: 'Cup', params: DEFAULT_BIN_PARAMS },
  ]);
  return designIds.cup;
}

function putInAccount(id: DesignId, name: string): void {
  const payload = { name, params: DEFAULT_BIN_PARAMS };
  account.set(id, syncPutBody('designs', payload, YESTERDAY) as Envelope);
}

function signIn(): Promise<ClaimResult> {
  useSessionStore.setState({ status: 'authenticated', user: USER });
  return runClaim({
    adapters: syncAdapters,
    userId: USER.userId,
    newAccountLabel: USER.email,
    promptAccountMismatch: async () => 'merge',
  });
}

const nameHere = async (id: DesignId): Promise<string> => expectOk(await loadDesign(id)).name;
const nameInAccount = (id: DesignId): unknown =>
  (account.get(id)?.design as { name?: unknown } | undefined)?.name;
const queued = async (): Promise<string[]> => (await getAll()).map((entry) => entry.id);

async function send(): Promise<void> {
  start(syncAdapters);
  await flushNow();
}

beforeEach(async () => {
  resetAllStores();
  localStorage.clear();
  clearLastSignedInUserId();
  await clearAll();
  await clearAllData();
  await clearDesigns();
  registerDesignStorePort(designStoreAdapter);
  account = new Map();
  puts = [];
  failing = () => false;
  isFileLost = false;
  vi.stubGlobal('fetch', serve);
});

afterEach(async () => {
  await stop();
  resetPullState();
  resetDesignStorePort();
  useSessionStore.setState({ status: 'anonymous', user: null });
  vi.unstubAllGlobals();
});

it('takes the design of the account over the one that a link stored later', async () => {
  const id = await openLink();
  putInAccount(id, LAPTOP);

  expect(await signIn()).toEqual({ status: 'merged', pulled: 1, pushed: 0 });

  expect(await queued()).toEqual([]);
  await send();
  expect(puts).toEqual([]);
  expect(await nameHere(id)).toBe(LAPTOP);
  expect(nameInAccount(id)).toBe(LAPTOP);
});

it('sends the design of a link that the account does not have, and only once', async () => {
  const id = await openLink();

  expect(await signIn()).toEqual({ status: 'merged', pulled: 0, pushed: 1 });

  await send();
  expect(nameInAccount(id)).toBe('Cup');
  expect(await signIn()).toEqual({ status: 'merged', pulled: 0, pushed: 0 });
});

it('sends a change that the person made after the link opened', async () => {
  const id = await openLink();
  putInAccount(id, LAPTOP);
  expectOk(await updateDesignName(id, 'Edited here'));

  await signIn();

  await send();
  expect(await nameHere(id)).toBe('Edited here');
  expect(nameInAccount(id)).toBe('Edited here');
});

it('sends new tags also when the link opened again after them', async () => {
  const id = await openLink();
  putInAccount(id, LAPTOP);
  expectOk(await updateDesignTags(id, ['kitchen']));
  await openLink();

  await signIn();

  await send();
  expect(expectOk(await loadDesign(id)).tags).toEqual(['kitchen']);
  expect(account.get(id)?.design).toMatchObject({ name: 'Cup', tags: ['kitchen'] });
});

it('takes the copy of the account for a design that a link stored beside a changed one', async () => {
  const changed = await openLink();
  expectOk(await updateDesignName(changed, 'Edited here'));
  const beside = await openLink();
  expect(beside).not.toBe(changed);
  putInAccount(changed, 'Cup');
  putInAccount(beside, LAPTOP);

  await signIn();

  await send();
  expect(puts).toEqual([changed]);
  expect(await nameHere(changed)).toBe('Edited here');
  expect(await nameHere(beside)).toBe(LAPTOP);
});

it('sends the design of a link when the account lists it but lost its file', async () => {
  const id = await openLink();
  putInAccount(id, LAPTOP);
  isFileLost = true;
  await signIn();

  await pullNow(syncAdapters);

  await send();
  expect(puts).toEqual([id]);
  expect(nameInAccount(id)).toBe('Cup');
});

it.each([
  ['got no manifest', (path: string) => path === 'manifest'],
  ['could not download the design', (path: string) => path !== 'manifest'],
])('takes the design of the account in a later pull after a sign-in that %s', async (_, fails) => {
  const id = await openLink();
  putInAccount(id, LAPTOP);
  failing = fails;
  await signIn();
  expect(await nameHere(id)).toBe('Cup');

  failing = (path) => path !== 'manifest';
  await pullNow(syncAdapters);
  expect(await queued()).toEqual([]);
  expect(await nameHere(id)).toBe('Cup');

  failing = () => false;
  await pullNow(syncAdapters);
  expect(await queued()).toEqual([]);
  expect(await nameHere(id)).toBe(LAPTOP);
  expect(pullState.unqueued.has('designs')).toBe(false);
});
