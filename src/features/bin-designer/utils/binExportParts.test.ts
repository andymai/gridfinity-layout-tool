import { describe, expect, it } from 'vitest';
import { isLidPiece, selectBinParts } from '@/features/bin-designer/utils/binExportParts';

const pieces = ['bin', 'lid', 'lid-baseplate', 'lid-part-2', 'feet', 'divider-horizontal'].map(
  (label) => ({ label })
);

describe('binExportParts', () => {
  it('counts every piece of the lid assembly as the lid', () => {
    expect(pieces.filter(({ label }) => isLidPiece(label)).map(({ label }) => label)).toEqual([
      'lid',
      'lid-baseplate',
      'lid-part-2',
    ]);
    expect(isLidPiece('slide-tray')).toBe(false);
  });

  it('keeps the bin and its other parts apart from the lid', () => {
    expect(selectBinParts(pieces, 'bin').map(({ label }) => label)).toEqual([
      'bin',
      'feet',
      'divider-horizontal',
    ]);
    expect(selectBinParts(pieces, 'lid')).toHaveLength(3);
    expect(selectBinParts(pieces, 'all')).toHaveLength(pieces.length);
  });
});
