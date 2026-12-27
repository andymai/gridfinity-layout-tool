/** The part of a fake Redis that the cover scripts need. */
interface CoverHashes {
  hget: (key: string, field: string) => Promise<string | null>;
  hset: (key: string, fields: Record<string, string>) => Promise<unknown>;
}

/**
 * Emulates the scripts that set and clear the cover of a design;
 * communityPrintStore.integration.test.ts runs the real ones.
 */
export function coverScripts(redis: CoverHashes) {
  const write = async (card: string, coverPhotoUrl: string, coverPhotoThumbUrl: string) => {
    await redis.hset(card, { coverPhotoUrl, coverPhotoThumbUrl });
    return 1;
  };
  return {
    communityCoverSet: async (card: string, print: string, photo: string, thumb: string) => {
      if ((await redis.hget(print, 'status')) !== 'live') return 0;
      const photos = JSON.parse((await redis.hget(print, 'photos')) ?? '[]') as string[];
      return photos.includes(photo) ? write(card, photo, thumb) : 0;
    },
    communityCoverClear: async (card: string, path: string, ...photos: string[]) => {
      const cover = await redis.hget(card, 'coverPhotoUrl');
      if (!cover) return 0;
      const isGone = photos.includes(cover) || (path !== '' && cover.includes(path));
      return isGone ? write(card, '', '') : 0;
    },
  };
}
