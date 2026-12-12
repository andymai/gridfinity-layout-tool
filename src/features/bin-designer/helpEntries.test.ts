import { describe, it, expect } from 'vitest';
import { helpEntries } from './helpEntries';
import { groupForControl } from './settingsManifest';

describe('bin-designer helpEntries', () => {
  it('includes a print-bed-size entry pointing at print fit', () => {
    expect(helpEntries).toContainEqual(
      expect.objectContaining({
        id: 'feature/bin-designer/print-bed-size',
        kind: 'feature',
        routes: ['designer'],
        target: { surface: 'binDesigner:shape', controlId: 'bd-print-fit' },
      })
    );
  });

  it('points the grid and height units at Dimensions', () => {
    expect(helpEntries).toContainEqual(
      expect.objectContaining({
        id: 'feature/bin-designer/grid-units',
        target: { surface: 'binDesigner:shape', controlId: 'bd-dimensions' },
      })
    );
  });

  it('no longer targets the retired physical-units marker', () => {
    expect(helpEntries.some((e) => e.target.controlId === 'bd-physical-units')).toBe(false);
  });

  it('names the surface of the group that holds each control', () => {
    for (const entry of helpEntries) {
      const group = groupForControl(entry.target.controlId);
      const surface = group === 'top' ? 'binDesigner:lid' : `binDesigner:${group}`;
      expect(entry.target.surface, entry.id).toBe(surface);
    }
  });

  it('every entry is scoped to the designer route', () => {
    for (const entry of helpEntries) {
      expect(entry.routes).toEqual(['designer']);
    }
  });

  it('every entry references i18n keys (no inline strings)', () => {
    for (const entry of helpEntries) {
      expect(entry.titleKey).toMatch(/^help\.target\.binDesigner\./);
      expect(entry.descriptionKey).toMatch(/^help\.target\.binDesigner\./);
    }
  });
});
