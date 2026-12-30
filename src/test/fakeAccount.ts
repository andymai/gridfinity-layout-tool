import { SYNC_DELETED_AT_HEADER } from '@/core/sync/payloadKey';

export type AccountKind = 'layouts' | 'designs';
export type Envelope = Record<string, unknown> & { modifiedAt: number };
interface Item {
  readonly modifiedAt: number;
  readonly deletedAt?: number;
  readonly stored?: Envelope;
}

const refusal = (stored?: Envelope): Response => Response.json({ stored }, { status: 409 });

/** An account of `/api/sync` with the time rules of the server. `serve` takes the place of `fetch`. */
export class FakeAccount {
  readonly items = new Map<string, Item>();

  put(path: string, envelope: Envelope): Response {
    const { modifiedAt } = envelope;
    const item = this.items.get(path);
    if (item?.deletedAt !== undefined && item.deletedAt >= modifiedAt) {
      return new Response(null, { status: 410 });
    }
    if (item && item.deletedAt === undefined && item.modifiedAt > modifiedAt) {
      return refusal(item.stored);
    }
    this.items.set(path, { modifiedAt, stored: envelope });
    return Response.json({ envelope });
  }

  remove(path: string, requestedAt: number): Response {
    const item = this.items.get(path);
    const deletedAt = Math.min(requestedAt, Math.max(Date.now(), (item?.modifiedAt ?? 0) + 1));
    if (item && item.deletedAt === undefined && item.modifiedAt > deletedAt) {
      return refusal(item.stored);
    }
    if (item?.deletedAt === undefined || item.deletedAt < deletedAt) {
      this.items.set(path, { modifiedAt: deletedAt, deletedAt });
    }
    return new Response(null, { status: 204 });
  }

  readonly serve = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const path = url.replace('/api/sync/', '');
    if (path === 'manifest') {
      const list = (kind: AccountKind): object =>
        Object.fromEntries(
          [...this.items]
            .filter(([key]) => key.startsWith(`${kind}/`))
            .map(([key, { modifiedAt, deletedAt }]) => [
              key.slice(kind.length + 1),
              { modifiedAt, deletedAt, sizeBytes: 1 },
            ])
        );
      return Response.json({
        layouts: list('layouts'),
        designs: list('designs'),
        indexUpdatedAt: Date.now(),
      });
    }
    if (init.method === 'PUT') {
      return this.put(path, JSON.parse(init.body as string) as Envelope);
    }
    if (init.method === 'DELETE') {
      return this.remove(path, Number(new Headers(init.headers).get(SYNC_DELETED_AT_HEADER)));
    }
    const envelope = this.items.get(path)?.stored;
    return envelope ? Response.json({ envelope }) : new Response(null, { status: 404 });
  };
}
