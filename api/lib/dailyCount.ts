import { logger } from './logger.js';
import { getRedis } from './rateLimit.js';

const DAY_SECONDS = 24 * 60 * 60;

export function capFromEnv(value: string | undefined, fallback: number): number {
  const cap = Number(value);
  return Number.isFinite(cap) && cap > 0 ? cap : fallback;
}

/**
 * Counts the uses (one when not given) against today's counter and returns the day's count. Without
 * Redis, or when Redis or its INCR fails, production counts as over any cap:
 * these caps bound what a public endpoint costs.
 */
export async function countToday(
  keyFor: (day: string) => string,
  label: string,
  uses = 1
): Promise<number> {
  const closed = process.env.VERCEL_ENV === 'production' ? Number.POSITIVE_INFINITY : 1;
  const redis = getRedis();
  if (!redis) return closed;
  const key = keyFor(new Date().toISOString().slice(0, 10));
  try {
    const results = await redis
      .multi()
      .incrby(key, uses)
      .expire(key, DAY_SECONDS * 2)
      .exec();
    // ioredis reports a failed command inside MULTI as [error], with no value.
    const [error, count] = results?.[0] ?? [];
    return error || typeof count !== 'number' ? closed : count;
  } catch (error) {
    logger.error(`${label} daily count failed`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return closed;
  }
}
