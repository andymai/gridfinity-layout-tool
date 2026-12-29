import { CONSTRAINTS } from '@/core/constants';
import type { Bin } from '@/core/types';
import { linkedDesignFacts } from './linkedDesignFacts';

export function lowestBinHeight(bin: Pick<Bin, 'height' | 'linkedDesignId'>): number {
  if (bin.linkedDesignId === undefined) return CONSTRAINTS.MIN_BIN_HEIGHT;
  const facts = linkedDesignFacts(bin.linkedDesignId);
  const designHeight = facts?.height ?? facts?.itemHeight ?? bin.height;
  return Math.min(CONSTRAINTS.MIN_BIN_HEIGHT, designHeight, bin.height);
}
