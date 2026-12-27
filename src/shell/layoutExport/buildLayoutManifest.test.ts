import { describe, it, expect } from 'vitest';
import type { PlaceFit } from '@/shared/utils/placedBinExport';
import { buildLayoutManifest } from './buildLayoutManifest';
import type { LayoutManifestInput } from './buildLayoutManifest';

function base(overrides: Partial<LayoutManifestInput> = {}): LayoutManifestInput {
  return {
    layoutName: 'My Drawer',
    format: 'stl',
    bins: [
      {
        path: 'bins/box_1x1x6.stl',
        designName: 'box',
        widthUnits: 1,
        depthUnits: 1,
        heightUnits: 6,
        quantity: 12,
        filamentGrams: 8.4,
        printTimeMinutes: 35,
      },
    ],
    baseplate: { pieceCount: 4, guidePath: 'baseplate/print-guide.txt' },
    skipped: { unlinkedBins: 0, nonBinDesigns: 0, missingDesigns: 0 },
    totals: { filamentGrams: 100.8, printTimeMinutes: 420 },
    ...overrides,
  };
}

describe('buildLayoutManifest', () => {
  it('lists the layout, bins, quantities, and estimates', () => {
    const text = buildLayoutManifest(base());
    expect(text).toContain('Layout:   My Drawer');
    expect(text).toContain('Format:   STL');
    expect(text).toContain('bins/box_1x1x6.stl');
    expect(text).toContain('Quantity:  12');
    expect(text).toContain('1 × 1 × 6 units');
    // 12 bins of qty → header counts units and unique designs
    expect(text).toContain('Bins:     12 (1 unique design)');
  });

  it('formats total print time as hours and minutes', () => {
    const text = buildLayoutManifest(base());
    expect(text).toContain('~7h'); // 420 minutes
  });

  it('includes the estimate disclaimer when bins are present', () => {
    expect(buildLayoutManifest(base())).toContain('Estimates assume a standard bin');
  });

  it('lists companion parts when a design has them', () => {
    const text = buildLayoutManifest(
      base({
        bins: [{ ...base().bins[0], companions: ['lid', 'dividers'] }],
      })
    );
    expect(text).toContain('Includes:  lid, dividers');
  });

  it('points at the folder a split bin writes, not the unwritten whole path', () => {
    const text = buildLayoutManifest(base({ bins: [{ ...base().bins[0], splitPieces: 4 }] }));
    // The archive holds `bins/box_1x1x6/<piece>.stl`; the unsplit name is never
    // written, so pointing at it would send the reader after a missing file.
    expect(text).toContain('bins/box_1x1x6/');
    expect(text).not.toContain('  bins/box_1x1x6.stl\n');
    expect(text).toContain('Split:     4 pieces');
  });

  it('does not promise printed connectors when the design turned them off', () => {
    const withConnectors = buildLayoutManifest(
      base({ bins: [{ ...base().bins[0], splitPieces: 2, splitConnectors: true }] })
    );
    expect(withConnectors).toContain('join them with the printed connectors');

    const without = buildLayoutManifest(
      base({ bins: [{ ...base().bins[0], splitPieces: 2, splitConnectors: false }] })
    );
    expect(without).toContain('join them at the cut faces');
    expect(without).not.toContain('printed connectors');
  });

  it('warns that a split bin ships a companion that stays whole at full size', () => {
    const text = buildLayoutManifest(
      base({
        bins: [
          {
            ...base().bins[0],
            splitPieces: 4,
            companions: ['lid', 'feet'],
            oversizedCompanions: ['feet'],
          },
        ],
      })
    );
    expect(text).toContain('feet ship at full size');
  });

  it('says a bin its design keeps in one piece is larger than the bed', () => {
    const text = buildLayoutManifest(base({ bins: [{ ...base().bins[0], keptWhole: true }] }));
    expect(text).toContain('  bins/box_1x1x6.stl\n');
    expect(text).toContain(
      'Whole:     larger than the print bed. Its design turns splitting off,\n' +
        '               so split it in your slicer.'
    );
    expect(text).not.toContain('Split:');
  });

  it('keeps the plain path for a bin that prints whole', () => {
    const text = buildLayoutManifest(base({ bins: [{ ...base().bins[0], splitPieces: 1 }] }));
    expect(text).toContain('bins/box_1x1x6.stl');
    expect(text).not.toContain('Split:');
  });

  it('references the baseplate guide and piece count', () => {
    const text = buildLayoutManifest(base());
    expect(text).toContain('4 files in the baseplate/ folder');
    expect(text).toContain('See baseplate/print-guide.txt');
  });

  it('references the assembly-map image when present', () => {
    const text = buildLayoutManifest(
      base({
        baseplate: {
          pieceCount: 4,
          guidePath: 'baseplate/print-guide.txt',
          imagePath: 'baseplate/assembly-map.png',
        },
      })
    );
    expect(text).toContain('See baseplate/assembly-map.png');
    expect(text).toContain('labeled top-view');
  });

  it('renders a skipped section only when something was skipped', () => {
    expect(buildLayoutManifest(base())).not.toContain('─── Skipped ───');
    const withSkips = buildLayoutManifest(
      base({ skipped: { unlinkedBins: 28, nonBinDesigns: 1, missingDesigns: 2 } })
    );
    expect(withSkips).toContain('─── Skipped ───');
    expect(withSkips).toContain('28 grid bins skipped (not linked to a saved design)');
    expect(withSkips).toContain('1 linked design skipped (not a bin');
    expect(withSkips).toContain('2 linked designs skipped (could not be loaded)');
  });

  it('names the places of the bins that the layout makes too small to build', () => {
    const skipped = { unlinkedBins: 0, nonBinDesigns: 0, missingDesigns: 0 };
    const positions = [
      { x: 3, y: 0 },
      { x: 4, y: 2 },
    ];
    const manifest = buildLayoutManifest(
      base({
        skipped: {
          ...skipped,
          unbuildable: [
            { designName: 'Box', problem: 'compartments', positions },
            { designName: 'Riser', problem: 'height', positions: [{ x: 1, y: 1 }] },
            { designName: 'Strip', problem: 'feet', positions: [{ x: 5, y: 0 }] },
          ],
        },
      })
    );
    expect(manifest).toContain(
      "2 bins of Box skipped (the compartments are too small on this layout's grid): grid (3, 0), (4, 2)."
    );
    expect(manifest).toContain(
      "1 bin of Riser skipped (too short for a base at this layout's height unit): grid (1, 1)."
    );
    expect(manifest).toContain(
      "1 bin of Strip skipped (too narrow for a foot on this layout's grid): grid (5, 0)."
    );
  });

  it('renders the imported-mesh STEP skip line', () => {
    const manifest = buildLayoutManifest(
      base({
        skipped: {
          unlinkedBins: 0,
          nonBinDesigns: 0,
          missingDesigns: 0,
          meshDesignsStepSkipped: 2,
        },
      })
    );
    expect(manifest).toContain(
      '2 imported designs skipped (STEP is not available for imported meshes — export STL or 3MF)'
    );
  });

  it('lists the bins that the 3D engine crashed on, by design', () => {
    const skipped = { unlinkedBins: 0, nonBinDesigns: 0, missingDesigns: 0 };
    const at = (x: number, y: number) => ({ x, y });
    const manifest = buildLayoutManifest(
      base({
        skipped: {
          ...skipped,
          crashedDesigns: [
            { designName: 'Tray', positions: [at(0, 0), at(2, 0)] },
            { designName: 'Tray', positions: [at(4, 1)] },
          ],
        },
      })
    );
    expect(manifest).toContain('─── Skipped ───');
    expect(manifest).toContain(
      '  2 bins of Tray skipped (the 3D engine crashed): grid (0, 0), (2, 0).'
    );
    expect(manifest).toContain('  1 bin of Tray skipped (the 3D engine crashed): grid (4, 1).');
  });

  it('handles a bins-only or baseplate-absent export', () => {
    const text = buildLayoutManifest(base({ bins: [], baseplate: null }));
    expect(text).toContain('(no linked bin designs to export)');
    expect(text).not.toContain('─── Baseplate ───');
  });

  it('renders the label plates section with quantities and sheet paths', () => {
    const text = buildLayoutManifest(
      base({
        labels: [
          {
            sheetPaths: ['labels/hardware_plates_1.stl'],
            designs: [
              {
                designName: 'Hardware',
                plates: [
                  { widthU: 1, text: 'SCREWS', quantity: 2 },
                  { widthU: 2, text: '', quantity: 1 },
                ],
              },
            ],
          },
        ],
      })
    );
    expect(text).toContain('Label plates');
    expect(text).toContain('  Design: Hardware\n    labels/hardware_plates_1.stl');
    expect(text).toContain('2\u00d7 1U "SCREWS"');
    expect(text).toContain('1\u00d7 2U (blank)');
  });

  it('lists each design under the sheets it shares', () => {
    const text = buildLayoutManifest(
      base({
        labels: [
          {
            sheetPaths: ['labels/label-plates_1.stl'],
            designs: [
              { designName: 'Hardware', plates: [{ widthU: 1, text: 'SCREWS', quantity: 2 }] },
              {
                designName: 'Bits',
                plates: [{ widthU: 1, text: 'HEX', quantity: 1 }],
                oversizedCount: 1,
              },
            ],
          },
        ],
      })
    );
    expect(text).toContain(
      [
        '  Sheets for 2 designs:',
        '    labels/label-plates_1.stl',
        '    Design: Hardware',
        '      2\u00d7 1U "SCREWS"',
        '    Design: Bits',
        '      1\u00d7 1U "HEX"',
        '      1 plate skipped (wider than the print bed).',
      ].join('\n')
    );
  });

  it('omits the label plates section when absent', () => {
    expect(buildLayoutManifest(base())).not.toContain('Label plates');
    expect(buildLayoutManifest(base({ labels: null }))).not.toContain('Label plates');
  });

  // Three columns on one design differ only by overhang, so the file name alone
  // can't say which goes where; the manifest is the mapping.
  it('states the grid position of a single-placement extended variant', () => {
    const text = buildLayoutManifest(
      base({
        bins: [
          {
            ...base().bins[0],
            path: 'bins/box_pos2p5-0.stl',
            quantity: 1,
            atPositions: [{ x: 2.5, y: 0 }],
            placeFits: ['extended'],
          },
        ],
      })
    );
    expect(text).toContain('Position:  grid (2.5, 0) \u2014 extended to fit');
  });

  it('states why a variant has its own positions', () => {
    const textOf = (placeFits: readonly PlaceFit[]): string =>
      buildLayoutManifest(
        base({ bins: [{ ...base().bins[0], atPositions: [{ x: 3, y: 0 }], placeFits }] })
      );
    expect(textOf(['turned'])).toContain('grid (3, 0) \u2014 turned a quarter');
    expect(textOf(['slanted'])).toContain('grid (3, 0) \u2014 slanted for its row');
    expect(textOf(['extended', 'turned'])).toContain(
      'grid (3, 0) \u2014 extended to fit, turned a quarter'
    );
  });

  // One file legitimately serves several positions when identical bins share a
  // design AND an overhang; a singular label would misread as a single spot.
  it('lists every position when one variant covers several placements', () => {
    const text = buildLayoutManifest(
      base({
        bins: [
          {
            ...base().bins[0],
            quantity: 3,
            atPositions: [
              { x: 0, y: 0 },
              { x: 2.5, y: 0 },
              { x: 5, y: 0 },
            ],
            placeFits: ['extended'],
          },
        ],
      })
    );
    expect(text).toContain('Positions: grid (0, 0), (2.5, 0), (5, 0) \u2014 extended to fit');
  });

  it('states the remainder rather than silently truncating a long list', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ x: i, y: 0 }));
    const text = buildLayoutManifest(
      base({ bins: [{ ...base().bins[0], quantity: 9, atPositions: many }] })
    );
    expect(text).toContain('+3 more');
  });

  it('omits the position line for a plain (non-extended) bin', () => {
    expect(buildLayoutManifest(base())).not.toContain('Position:');
  });

  describe('project file', () => {
    function project(plateCount: number, oversizeNames: string[] = []) {
      return buildLayoutManifest(
        base({
          format: '3mf',
          project: { fileName: 'My Drawer.3mf', plateCount, partCount: 7, oversizeNames },
        })
      );
    }

    it('calls a one-plate project ready to slice without asking for Arrange', () => {
      const text = project(1);
      expect(text).toContain('7 parts on one build plate, ready to slice.');
      expect(text).not.toContain('Arrange');
    });

    it('tells the reader to arrange a multi-plate project in the slicer', () => {
      const text = project(3);
      expect(text).toContain('7 parts, about 3 build plates on your bed.');
      expect(text).toContain('Press A (Arrange all objects) to spread them across plates.');
      expect(text).not.toContain('ready to slice');
    });

    it('names parts larger than the bed', () => {
      expect(project(2, ['Baseplate'])).toContain('Larger than the print bed: Baseplate');
    });

    it('never calls a lone oversized part ready to slice', () => {
      const text = project(1, ['Baseplate']);
      expect(text).toContain('7 parts on one build plate.');
      expect(text).not.toContain('ready to slice');
      expect(text).toContain('Larger than the print bed: Baseplate');
    });
  });
});
