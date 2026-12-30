import type { FreeLeft, Rest } from './sessionTypes';

/** Reads the free questions left from the status or an answer. Null: the server names none. */
export function leftOf(value: unknown): FreeLeft | null {
  const { standard, quick, until, network } = (value ?? {}) as Record<string, unknown>;
  const ends = typeof until === 'string' ? Date.parse(until) : Number.NaN;
  if (typeof standard !== 'number' || typeof quick !== 'number') return null;
  if (!Number.isFinite(ends)) return null;
  return { standard, quick, until: ends, ...(network === true ? { network } : {}) };
}

/**
 * Reads a rest from a refusal, a stream notice or the status answer. Null: the
 * body reports none. This module imports no code, so the app's startup can
 * read the status with it.
 */
export function restOf(body: unknown): Rest | null {
  const said = (body ?? {}) as Record<string, unknown>;
  const own = said.code === 'DAILY_LIMIT' || said.limited === true;
  const all = said.code === 'RESTING' || said.code === 'resting' || said.resting === true;
  if (!own && !all) return null;
  const time = typeof said.backAt === 'string' ? Date.parse(said.backAt) : Number.NaN;
  return {
    own,
    limit: own && typeof said.limit === 'number' ? said.limit : null,
    backAt: Number.isFinite(time) ? time : null,
  };
}
