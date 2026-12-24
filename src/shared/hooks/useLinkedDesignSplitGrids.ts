/**
 * The saved designs that cut along grid lines, with the facts a layout needs to
 * cut their placed bins where the export does.
 *
 * Same wiring as `useLinkedDesignsKeptWhole`: the bin-designer registry carries
 * the facts (`CustomBinRef.splitGrid`) and the shell registers it here.
 * Unregistered, every design cuts equal pieces.
 */

import type { DesignId } from '@/core/types';
import { createRegisteredSource } from '@/shared/hooks/createRegisteredSource';
import type { LinkedSplitGrid } from '@/shared/utils/splitFootCells';

const splitGrids = createRegisteredSource<ReadonlyMap<DesignId, LinkedSplitGrid>>(new Map());

export const registerLinkedSplitGrids = splitGrids.register;

export const useLinkedDesignSplitGrids = splitGrids.useValue;
