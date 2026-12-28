import { describe, expect, it } from 'vitest';
import { assemblyFileName, importedMeshFileName } from '@/shared/items/exportFileNames';

const envelope = { width: 2, depth: 3 };

describe('assemblyFileName', () => {
  it('names a workshop by its footprint', () => {
    expect(assemblyFileName(envelope)).toBe('workshop_2x3');
  });
});

describe('importedMeshFileName', () => {
  it('turns spaces and brackets into single underscores and drops the extension', () => {
    expect(importedMeshFileName(envelope, { asset: { name: 'Deep bin (v2).stl' } })).toBe(
      'Deep_bin_v2'
    );
  });

  it('falls back to the footprint when the name has no usable character', () => {
    expect(importedMeshFileName(envelope, { asset: { name: '(  ).stl' } })).toBe(
      'imported_bin_2x3'
    );
  });

  it('cuts a long name to 48 characters', () => {
    const name = `${'a'.repeat(60)}.stl`;
    expect(importedMeshFileName(envelope, { asset: { name } })).toBe('a'.repeat(48));
  });
});
