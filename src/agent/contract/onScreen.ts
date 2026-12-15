import { z } from 'zod';

/**
 * What the tool on screen shows that its read names: a build that failed, or
 * warnings. It carries no content, so it goes with every question, also
 * before the reader lets Ask AI read; the read gives the details.
 */
export const onScreen = z.enum(['failedBuild', 'warnings']);
export type OnScreen = z.infer<typeof onScreen>;
