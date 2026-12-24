import { describe, expect, it } from 'vitest';
import { createStartingLayout, isUntouchedStartingLayout } from './startingLayout';
import type { Layout } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import { createTestBin } from '@/test/testUtils';

describe('isUntouchedStartingLayout', () => {
  it.each([
    ['a phone', 400],
    ['a wide screen', 1600],
  ])('knows the layout of %s again after it was stored', (_screen, viewportWidth) => {
    const stored = JSON.parse(JSON.stringify(createStartingLayout(viewportWidth))) as Layout;
    expect(isUntouchedStartingLayout(stored)).toBe(true);
    expect(isUntouchedStartingLayout({ ...stored, folderId: null })).toBe(true);
  });

  const start = createStartingLayout(1600);
  it.each<[string, Partial<Layout>]>([
    ['a bin', { bins: [createTestBin()] }],
    ['a name', { name: 'Kitchen' }],
    ['a folder', { folderId: 'folder-1' }],
    ['another drawer size', { drawer: { ...start.drawer, width: gridUnits(7) } }],
    ['a measured drawer', { drawer: { ...start.drawer, measuredMm: { width: 400, depth: 300 } } }],
    ['another grid', { gridUnitMm: mm(50) }],
    ['a second layer', { layers: [...start.layers, ...start.layers] }],
    ['a renamed layer', { layers: [{ ...start.layers[0], name: 'Top' }] }],
    ['another color', { categories: [{ ...start.categories[0], color: '#000000' }] }],
  ])('takes a layout with %s for the work of a person', (_what, change) => {
    expect(isUntouchedStartingLayout({ ...start, ...change })).toBe(false);
  });
});
