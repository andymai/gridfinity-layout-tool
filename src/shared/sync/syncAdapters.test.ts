// @vitest-environment jsdom
// The real engine, outbox, adapters and storage. Only the server is faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import * as engine from '@/core/sync/engine';
import { clearAll as clearOutbox, getAll as outboxGetAll } from '@/core/sync/outbox';
import { PAYLOAD_KEY } from '@/core/sync/payloadKey';
import { baseplateDesignId, designId } from '@/core/types';
import * as baseplates from '@/features/baseplate/storage/BaseplateStorage';
import * as designs from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { expectOk } from '@/test/testUtils';
import { syncAdapters } from './syncAdapters';

const [FIRST, BETWEEN, LAST] = [1_000_000, 2_000_000, 3_000_000];

interface Copy {
  name: string;
  modifiedAt: number;
}

afterEach(async () => {
  await engine.stop();
  await clearOutbox();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  {
    kind: 'designs' as const,
    params: DEFAULT_BIN_PARAMS,
    create: async (name: string) =>
      expectOk(
        await designs.saveDesign({
          name,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      ).id,
    rename: async (id: string, name: string) =>
      expectOk(await designs.updateDesignName(designId(id), name)),
  },
  {
    kind: 'baseplates' as const,
    params: DEFAULT_BASEPLATE_PARAMS,
    create: async (name: string) =>
      expectOk(
        await baseplates.saveDesign({ name, params: DEFAULT_BASEPLATE_PARAMS, thumbnail: null })
      ).id,
    rename: async (id: string, name: string) =>
      expectOk(await baseplates.updateDesignName(baseplateDesignId(id), name)),
  },
])('a refused upload in $kind', ({ kind, params, create, rename }) => {
  let server: Copy;
  let uploads: Copy[];
  let answerUploads: () => void;

  const held = async (id: string): Promise<Copy | null> => {
    const item = await syncAdapters[kind].get(id);
    return item && { name: item.payload.name, modifiedAt: item.modifiedAt };
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIRST });
    server = { name: 'other device', modifiedAt: BETWEEN };
    uploads = [];
    const answered = new Promise<void>((resolve) => {
      answerUploads = resolve;
    });
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const sent = { name: body[PAYLOAD_KEY[kind]].name, modifiedAt: body.modifiedAt };
      uploads.push(sent);
      await answered;
      if (sent.modifiedAt < server.modifiedAt) {
        const { name, modifiedAt } = server;
        const stored = { [PAYLOAD_KEY[kind]]: { name, params }, modifiedAt, schemaVersion: 99 };
        return Response.json({ stored }, { status: 409 });
      }
      server = sent;
      return new Response(null, { status: 200 });
    });
    engine.start(syncAdapters);
  });

  it('keeps a save made during the upload, and uploads it next', async () => {
    const replaced = vi.fn();
    engine.onEngineEvent(replaced);
    const id = await create('local-1');
    await vi.waitFor(() => expect(uploads).toHaveLength(1));

    vi.setSystemTime(LAST);
    await rename(id, 'local-2');
    answerUploads();

    await vi.waitFor(() => expect(server).toEqual({ name: 'local-2', modifiedAt: LAST }));
    expect(await held(id)).toEqual(server);
    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
    expect(replaced).not.toHaveBeenCalled();
  });

  it('still takes a copy newer than every save here, and says so', async () => {
    const replaced = vi.fn();
    engine.onEngineEvent(replaced);
    const id = await create('local-1');
    answerUploads();

    await vi.waitFor(() =>
      expect(replaced).toHaveBeenCalledWith({ type: 'remote-replaced-local', kind, id })
    );
    expect(await held(id)).toEqual(server);
    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
    expect(uploads).toHaveLength(1);
  });
});
