export type BinExportParts = 'all' | 'bin' | 'lid';

const LID_LABEL = /^lid(-baseplate)?(-part-\d+)?$/;

export function isLidPiece(label: string): boolean {
  return LID_LABEL.test(label);
}

export function selectBinParts<T extends { readonly label: string }>(
  pieces: readonly T[],
  parts: BinExportParts
): T[] {
  if (parts === 'all') return [...pieces];
  return pieces.filter(({ label }) => isLidPiece(label) === (parts === 'lid'));
}
