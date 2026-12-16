/**
 * The saved designs that turn splitting off (`splitToFitBed: false`).
 *
 * Layout surfaces ask "is this placed bin cut to fit the bed" synchronously,
 * and the switch lives in each design's params in IndexedDB. The bin-designer
 * registry carries it (`CustomBinRef.splitToFitBed`), and the shell registers
 * that registry here (`LinkedRiseRegistration`). Unregistered, every design
 * splits.
 */

import type { DesignId } from '@/core/types';
import { createRegisteredSource } from '@/shared/hooks/createRegisteredSource';

const keptWhole = createRegisteredSource<ReadonlySet<DesignId>>(new Set());

export const registerKeptWholeDesigns = keptWhole.register;

/** The set as it stands now, for code outside React. */
export const keptWholeDesigns = keptWhole.read;

export const useLinkedDesignsKeptWhole = keptWhole.useValue;
