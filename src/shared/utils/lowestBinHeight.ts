import { CONSTRAINTS } from '@/core/constants';
import type { Bin, DesignId } from '@/core/types';
import { linkedDesignFacts } from './linkedDesignFacts';

export type DesignHeightOf = (design: DesignId) => number | undefined;

const registryHeight: DesignHeightOf = (design) => {
  const facts = linkedDesignFacts(design);
  return facts?.height ?? facts?.itemHeight;
};

export function lowestBinHeight(
  bin: Pick<Bin, 'height' | 'linkedDesignId'>,
  designHeightOf: DesignHeightOf = registryHeight
): number {
  if (bin.linkedDesignId === undefined) return CONSTRAINTS.MIN_BIN_HEIGHT;
  const designHeight = designHeightOf(bin.linkedDesignId) ?? bin.height;
  return Math.min(CONSTRAINTS.MIN_BIN_HEIGHT, designHeight, bin.height);
}
