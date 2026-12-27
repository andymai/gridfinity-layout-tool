import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type { CommunityDesignRecord } from '../../../api/_lib/communityStore';
import type * as BlobStoreModule from '../../../api/_lib/blobStore.js';
import type { Args } from '../lib/args';

const mocks = vi.hoisted(() => ({
  getJsonVersion: vi.fn(),
  holdsJson: vi.fn(),
  putJsonIfMatch: vi.fn(),
  connect: vi.fn(),
}));

vi.mock('../../../api/_lib/blobStore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof BlobStoreModule>()),
  getJsonVersion: mocks.getJsonVersion,
  holdsJson: mocks.holdsJson,
  putJsonIfMatch: mocks.putJsonIfMatch,
}));

vi.mock('../lib/redis.js', () => ({
  connect: mocks.connect,
}));

const { feature, unfeature } = await import('../commands/feature.js');
const { communityDesignBlobPath } = await import('../../../api/_lib/communityStore.js');

const RECORD = {
  id: 'abc123DEF456',
  featured: false,
  updatedAt: 1,
} as CommunityDesignRecord;

/** The record as the blob store gives it, with the tag that a write must name. */
function stored(overrides: Partial<CommunityDesignRecord> = {}) {
  return { value: { ...RECORD, ...overrides }, etag: '"record-tag"', uploadedAt: 1, sizeBytes: 1 };
}

function baseArgs(command: string, positional: string[], reason: string | null = null): Args {
  return { command, positional, json: false, yes: false, help: false, reason };
}

function createRedis() {
  return {
    hset: vi.fn(async () => 1),
    quit: vi.fn(async () => undefined),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('TOKEN_SALT', 'test-salt');
  mocks.putJsonIfMatch.mockResolvedValue(true);
  mocks.holdsJson.mockResolvedValue(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('feature/unfeature commands', () => {
  it('requires an id', async () => {
    expect(await feature(baseArgs('feature', []))).toBe(2);
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it('rejects a malformed id before touching redis', async () => {
    expect(await feature(baseArgs('feature', ['nope!']))).toBe(2);
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it('exits 1 when the design blob does not exist', async () => {
    mocks.getJsonVersion.mockResolvedValue(null);
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).toBe(1);
    expect(mocks.putJsonIfMatch).not.toHaveBeenCalled();
    expect(redis.hset).not.toHaveBeenCalled();
    expect(redis.quit).toHaveBeenCalledTimes(1);
  });

  it('feature sets the flag on both the blob and the card hash', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored());
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).toBe(0);
    const [path, written, etag] = mocks.putJsonIfMatch.mock.calls[0] as [
      string,
      CommunityDesignRecord,
      string,
    ];
    expect(written.featured).toBe(true);
    // A15: featuring is not a content edit, so updatedAt must not move on
    // either the blob or the card hash (no updatedAt written to the hash).
    expect(written.updatedAt).toBe(RECORD.updatedAt);
    expect(path).toBe(communityDesignBlobPath('abc123DEF456'));
    expect(etag).toBe('"record-tag"');
    expect(written.featureReason).toBe('clever');
    expect(redis.hset).toHaveBeenCalledWith('community:design:abc123DEF456', {
      featured: '1',
      featureReason: 'clever',
    });
    expect(redis.hset).not.toHaveBeenCalledWith(
      'community:design:abc123DEF456',
      expect.objectContaining({ updatedAt: expect.anything() })
    );
  });

  it('unfeature clears the flag on both writers', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored({ featured: true }));
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await unfeature(baseArgs('unfeature', ['abc123DEF456']))).toBe(0);
    const written = mocks.putJsonIfMatch.mock.calls[0][1] as CommunityDesignRecord;
    expect(written.featured).toBe(false);
    // Cleared on unfeature so a later re-feature cannot inherit a stale reason.
    expect(written.featureReason).toBe('');
    expect(redis.hset).toHaveBeenCalledWith('community:design:abc123DEF456', {
      featured: '0',
      featureReason: '',
    });
  });

  it.each([
    ['the CDN still serves an older record', 'stale', true],
    ['the author saves an update at the same time', stored(), false],
  ])('changes nothing and exits 1 when %s', async (_when, read, written) => {
    mocks.getJsonVersion.mockResolvedValue(read);
    mocks.putJsonIfMatch.mockResolvedValue(written);
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).toBe(1);

    expect(mocks.putJsonIfMatch).toHaveBeenCalledTimes(read === 'stale' ? 0 : 1);
    expect(redis.hset).not.toHaveBeenCalled();
    expect(redis.quit).toHaveBeenCalledTimes(1);
  });

  it('writes the card when the store refuses the repeat of its own write', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored());
    mocks.putJsonIfMatch.mockResolvedValue(false);
    mocks.holdsJson.mockResolvedValue(true);
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).toBe(0);

    const [path, written] = mocks.putJsonIfMatch.mock.calls[0] as [string, CommunityDesignRecord];
    expect(mocks.holdsJson).toHaveBeenCalledWith(path, written);
    expect(redis.hset).toHaveBeenCalledWith('community:design:abc123DEF456', {
      featured: '1',
      featureReason: 'clever',
    });
  });

  it('writes the card when the write failed for good, but its record is there', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored());
    mocks.putJsonIfMatch.mockRejectedValue(new Error('outage'));
    mocks.holdsJson.mockResolvedValue(true);
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).toBe(0);
    expect(redis.hset).toHaveBeenCalledTimes(1);
  });

  it('reports the failed write, and leaves the card, when its record is not there', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored());
    mocks.putJsonIfMatch.mockRejectedValue(new Error('outage'));
    const redis = createRedis();
    mocks.connect.mockReturnValue(redis);

    await expect(feature(baseArgs('feature', ['abc123DEF456'], 'clever'))).rejects.toThrow(
      'outage'
    );
    expect(redis.hset).not.toHaveBeenCalled();
    expect(redis.quit).toHaveBeenCalledTimes(1);
  });

  it('refuses to feature without a stated reason', async () => {
    // An unexplained star is the least legible signal in the gallery.
    expect(await feature(baseArgs('feature', ['abc123DEF456']))).toBe(2);
    expect(mocks.putJsonIfMatch).not.toHaveBeenCalled();
  });

  it('refuses a reason outside the closed set', async () => {
    expect(await feature(baseArgs('feature', ['abc123DEF456'], 'because-i-said-so'))).toBe(2);
    expect(mocks.putJsonIfMatch).not.toHaveBeenCalled();
  });

  it('needs no reason to unfeature', async () => {
    mocks.getJsonVersion.mockResolvedValue(stored({ featured: true }));
    mocks.connect.mockReturnValue(createRedis());

    expect(await unfeature(baseArgs('unfeature', ['abc123DEF456']))).toBe(0);
  });
});
