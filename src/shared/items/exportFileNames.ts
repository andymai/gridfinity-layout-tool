import type { ItemEnvelope } from '@/shared/types/item';

type Footprint = Pick<ItemEnvelope, 'width' | 'depth'>;

export function assemblyFileName(envelope: Footprint): string {
  return `workshop_${envelope.width}x${envelope.depth}`;
}

function sanitizeFileStem(name: string): string {
  const stem = name
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return stem.slice(0, 48);
}

export function importedMeshFileName(
  envelope: Footprint,
  structure: { readonly asset: { readonly name: string } }
): string {
  return (
    sanitizeFileStem(structure.asset.name) || `imported_bin_${envelope.width}x${envelope.depth}`
  );
}
