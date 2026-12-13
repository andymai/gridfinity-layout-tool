import { WHATS_NEW_ENTRIES } from '../../../../src/features/whats-new/entries.ts';
import { publicWhatsNew, utcDay } from '../whatsNew.ts';
import type { PublicWhatsNewMonth } from '../whatsNew.ts';

declare const data: PublicWhatsNewMonth[];
export { data };

export default {
  watch: ['../../../../src/features/whats-new/entries.ts'],
  load(): PublicWhatsNewMonth[] {
    return publicWhatsNew(WHATS_NEW_ENTRIES, utcDay());
  },
};
