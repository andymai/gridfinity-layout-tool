import type { Redis } from 'ioredis';
import { scanSessionKey, scanSessionPhotosKey } from './redisKeys.js';
import { ASSISTANT_SCAN_PHOTOS, type AssistantScanPhoto } from './scanSession.js';

/** An added photo's number in its scan, from 1, as read_photo_scan names it. */
export type AssistantScanAppend = { readonly photo: number } | 'full' | 'expired';

// One script, so that two uploads cannot both take the last place. The list
// gets the scan's own time left, so it never outlives the scan. A scan with no
// deadline (PTTL -1) is refused like a gone one: its photos would never end.
const APPEND_LUA = `
local left = redis.call('PTTL', KEYS[1])
if left <= 0 then return -1 end
if redis.call('LLEN', KEYS[2]) >= tonumber(ARGV[2]) then return 0 end
local count = redis.call('RPUSH', KEYS[2], ARGV[1])
redis.call('PEXPIRE', KEYS[2], left)
return count
`;

export async function appendAssistantScanPhoto(
  redis: Redis,
  token: string,
  photo: AssistantScanPhoto
): Promise<AssistantScanAppend> {
  const result = await redis.eval(
    APPEND_LUA,
    2,
    scanSessionKey(token),
    scanSessionPhotosKey(token),
    JSON.stringify(photo),
    ASSISTANT_SCAN_PHOTOS
  );
  if (typeof result === 'number' && result > 0) return { photo: result };
  return result === 0 ? 'full' : 'expired';
}
