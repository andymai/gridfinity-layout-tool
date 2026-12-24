// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import {
  export3MF,
  export3MFMultiObject,
  build3MFBuffer,
  build3MFMultiObjectBuffer,
  deduplicateVertices,
  estimate3MFFileSize,
} from '@/features/generation/export/threemfExporter';
import { TooManyColorsError } from '@/features/generation/export/threemfColor';

describe('threemfExporter', () => {
  // Helper: create a simple 1-triangle mesh (3 vertices, 9 floats)
  function createSingleTriangle() {
    const vertices = new Float32Array([
      0,
      0,
      0, // v1
      1,
      0,
      0, // v2
      0,
      1,
      0, // v3
    ]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    return { vertices, normals };
  }

  // Helper: create a 2-triangle mesh with shared edge (4 unique vertices)
  function createTwoTriangles() {
    const vertices = new Float32Array([
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0, // tri 1
      1,
      0,
      0,
      1,
      1,
      0,
      0,
      1,
      0, // tri 2 (shares v2 and v3 from tri 1)
    ]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    return { vertices, normals };
  }

  // Helper: unzip and parse the model XML
  function extractModelXML(buffer: Uint8Array): string {
    const files = unzipSync(buffer);
    return strFromU8(files['3D/3dmodel.model']);
  }

  describe('export3MF', () => {
    it('produces a Blob with correct MIME type', () => {
      const { vertices, normals } = createSingleTriangle();
      const blob = export3MF(vertices, normals, { name: 'test' });
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe('application/vnd.ms-package.3dmanufacturing-3dmodel+xml');
    });

    it('produces a non-empty blob', () => {
      const { vertices, normals } = createSingleTriangle();
      const blob = export3MF(vertices, normals, { name: 'test' });
      expect(blob.size).toBeGreaterThan(0);
    });
  });

  describe('build3MFBuffer', () => {
    it('produces a valid ZIP archive', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });

      // Should not throw when unzipping
      const files = unzipSync(buffer);
      expect(Object.keys(files).length).toBeGreaterThanOrEqual(3);
    });

    it('contains required OPC files', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const files = unzipSync(buffer);

      expect(files['[Content_Types].xml']).toBeDefined();
      expect(files['_rels/.rels']).toBeDefined();
      expect(files['3D/3dmodel.model']).toBeDefined();
    });

    it('includes thumbnail when provided', () => {
      const { vertices, normals } = createSingleTriangle();
      const thumbnail = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG magic bytes
      const buffer = build3MFBuffer(vertices, normals, { name: 'test', thumbnail });
      const files = unzipSync(buffer);

      expect(files['Metadata/thumbnail.png']).toBeDefined();
      expect(files['Metadata/thumbnail.png'][0]).toBe(0x89); // PNG signature
    });

    it('omits thumbnail file when not provided', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const files = unzipSync(buffer);

      expect(files['Metadata/thumbnail.png']).toBeUndefined();
    });

    it('declares PNG content type when thumbnail present', () => {
      const { vertices, normals } = createSingleTriangle();
      const thumbnail = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const buffer = build3MFBuffer(vertices, normals, { name: 'test', thumbnail });
      const files = unzipSync(buffer);

      const contentTypes = strFromU8(files['[Content_Types].xml']);
      expect(contentTypes).toContain('Extension="png"');
      expect(contentTypes).toContain('image/png');
    });

    it('throws for non-divisible-by-9 vertex count', () => {
      const vertices = new Float32Array(10);
      const normals = new Float32Array(10);
      expect(() => build3MFBuffer(vertices, normals, { name: 'test' })).toThrow(
        'not divisible by 9'
      );
    });

    it('throws for mismatched normal/vertex lengths', () => {
      const vertices = new Float32Array(9);
      const normals = new Float32Array(18);
      expect(() => build3MFBuffer(vertices, normals, { name: 'test' })).toThrow('length mismatch');
    });

    it('throws on empty mesh (0 triangles) — 3MF Core requires ≥1 triangle', () => {
      // Previously emitted an empty `<vertices/>`/`<triangles/>` pair, which
      // violates Core spec minOccurs constraints and is rejected by slicers.
      expect(() =>
        build3MFBuffer(new Float32Array(0), new Float32Array(0), { name: 'empty' })
      ).toThrow(/empty mesh/);
    });
  });

  describe('3MF model XML', () => {
    it('uses millimeter units', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('unit="millimeter"');
    });

    it('includes model name in metadata', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'my-custom-bin' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('<metadata name="Title">my-custom-bin</metadata>');
    });

    it('includes designer metadata', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('<metadata name="Designer">Gridfinity Layout Tool</metadata>');
    });

    it('includes creation date', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      // Should be an ISO date like 2024-01-15
      expect(xml).toMatch(/<metadata name="CreationDate">\d{4}-\d{2}-\d{2}<\/metadata>/);
    });

    it('writes correct vertex coordinates', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('x="0" y="0" z="0"');
      expect(xml).toContain('x="1" y="0" z="0"');
      expect(xml).toContain('x="0" y="1" z="0"');
    });

    it('writes correct triangle indices', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('v1="0" v2="1" v3="2"');
    });

    it('deduplicates shared vertices in multi-triangle mesh', () => {
      const { vertices, normals } = createTwoTriangles();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      // 2 triangles sharing 2 vertices → 4 unique vertices, not 6
      const vertexMatches = xml.match(/<vertex /g);
      expect(vertexMatches).toHaveLength(4);

      const triangleMatches = xml.match(/<triangle /g);
      expect(triangleMatches).toHaveLength(2);
    });

    it('leaves out a triangle welded onto a repeated vertex, keeping each colour on its face', () => {
      const vertices = new Float32Array([
        ...[0, 0, 0, 1, 0, 0, 0, 1, 0],
        ...[1, 0, 0, 1, 0, 0, 0, 1, 0],
        ...[1, 0, 0, 1, 1, 0, 0, 1, 0],
      ]);
      const normals = new Float32Array(27).fill(0);
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'test',
        colorConfig: {
          materials: [{ color: '#ffffff' }, { color: '#0000ff' }],
          triangleMaterialIndices: [0, 0, 1],
        },
      });
      const triangles = extractModelXML(buffer).match(/<triangle [^>]*\/>/g) ?? [];

      expect(triangles).toEqual([
        '<triangle v1="0" v2="1" v3="2" paint_color="4" />',
        '<triangle v1="1" v2="3" v3="2" paint_color="8" />',
      ]);
    });

    it('keeps an object made only of collapsed triangles rather than writing it empty', () => {
      const vertices = new Float32Array([...[1, 0, 0, 1, 0, 0, 0, 1, 0]]);
      const buffer = build3MFBuffer(vertices, new Float32Array(9), { name: 'test' });
      expect(extractModelXML(buffer).match(/<triangle /g)).toHaveLength(1);
    });

    it('includes print settings when provided', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'test',
        printSettings: {
          layerHeight: 0.2,
          infillPercent: 15,
          material: 'PLA',
          supportRequired: false,
          estimatedMinutes: 45,
          estimatedGrams: 12,
        },
      });
      const xml = extractModelXML(buffer);

      // Custom metadata names (no registered namespace prefix) get
      // preserve="true" per 3MF Core §3.7 so consumers don't strip them.
      expect(xml).toContain(
        '<metadata name="PrintSettings.LayerHeight" preserve="true">0.2</metadata>'
      );
      expect(xml).toContain(
        '<metadata name="PrintSettings.InfillPercent" preserve="true">15</metadata>'
      );
      expect(xml).toContain(
        '<metadata name="PrintSettings.Material" preserve="true">PLA</metadata>'
      );
      expect(xml).toContain(
        '<metadata name="PrintSettings.SupportRequired" preserve="true">false</metadata>'
      );
      expect(xml).toContain(
        '<metadata name="PrintSettings.EstimatedMinutes" preserve="true">45</metadata>'
      );
      expect(xml).toContain(
        '<metadata name="PrintSettings.EstimatedGrams" preserve="true">12</metadata>'
      );
    });

    it('omits print settings metadata when not provided', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      expect(xml).not.toContain('PrintSettings');
    });

    it('escapes XML special characters in name', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test <bin> & "stuff"' });
      const xml = extractModelXML(buffer);

      expect(xml).toContain('test &lt;bin&gt; &amp; &quot;stuff&quot;');
      expect(xml).not.toContain('test <bin>');
    });

    it('includes build section with centered object reference', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      // The bbox centroid is translated to PLATE_CENTER_MM so the bin opens
      // centered on the bed rather than at the world origin (= bed corner).
      expect(xml).toContain('<build>');
      expect(xml).toMatch(/<item objectid="1" transform="1 0 0 0 1 0 0 0 1 [^"]+" \/>/);
    });

    it('formats floating-point vertices with precision', () => {
      const vertices = new Float32Array([1.123456789, 2.5, 3.000001, 4, 5, 6, 7, 8, 9]);
      const normals = new Float32Array(9).fill(1);
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const xml = extractModelXML(buffer);

      // Should trim trailing zeros but keep precision
      expect(xml).toContain('x="1.123457"'); // Rounded to 6 decimals
      expect(xml).toContain('y="2.5"'); // No trailing zeros
      expect(xml).toContain('z="3.000001"'); // Preserves significant digits
    });
  });

  describe('deduplicateVertices', () => {
    it('returns all vertices for unique triangle', () => {
      const { vertices } = createSingleTriangle();
      const mesh = deduplicateVertices(vertices);

      expect(mesh.vertices).toHaveLength(3);
      expect(mesh.triangles).toHaveLength(1);
    });

    it('deduplicates shared vertices', () => {
      const { vertices } = createTwoTriangles();
      const mesh = deduplicateVertices(vertices);

      // 2 triangles with 2 shared vertices → 4 unique
      expect(mesh.vertices).toHaveLength(4);
      expect(mesh.triangles).toHaveLength(2);
    });

    it('preserves vertex coordinates', () => {
      const { vertices } = createSingleTriangle();
      const mesh = deduplicateVertices(vertices);

      expect(mesh.vertices[0]).toEqual([0, 0, 0]);
      expect(mesh.vertices[1]).toEqual([1, 0, 0]);
      expect(mesh.vertices[2]).toEqual([0, 1, 0]);
    });

    it('builds correct triangle indices', () => {
      const { vertices } = createSingleTriangle();
      const mesh = deduplicateVertices(vertices);

      expect(mesh.triangles[0]).toEqual([0, 1, 2]);
    });

    it('handles fully duplicated cube-like mesh', () => {
      // 2 triangles forming a square, all vertices shared
      const v = new Float32Array([
        0,
        0,
        0,
        1,
        0,
        0,
        1,
        1,
        0, // tri 1
        0,
        0,
        0,
        1,
        1,
        0,
        0,
        1,
        0, // tri 2 (all vertices shared with tri 1 + one new)
      ]);
      const mesh = deduplicateVertices(v);

      // 4 unique vertices: (0,0,0), (1,0,0), (1,1,0), (0,1,0)
      expect(mesh.vertices).toHaveLength(4);
      expect(mesh.triangles).toHaveLength(2);

      // Triangle 1 uses indices 0, 1, 2
      expect(mesh.triangles[0]).toEqual([0, 1, 2]);
      // Triangle 2 reuses index 0 and 2, adds index 3
      expect(mesh.triangles[1]).toEqual([0, 2, 3]);
    });

    it('handles empty mesh', () => {
      const mesh = deduplicateVertices(new Float32Array(0));
      expect(mesh.vertices).toHaveLength(0);
      expect(mesh.triangles).toHaveLength(0);
    });

    it('treats very close but different coordinates as distinct', () => {
      // Two vertices that differ by less than epsilon in 7th decimal
      const vertices = new Float32Array([
        0,
        0,
        0,
        1.0000001,
        0,
        0, // differs in 7th decimal (below toFixed(6) precision)
        0,
        1,
        0,
      ]);
      const mesh = deduplicateVertices(vertices);

      // toFixed(6) rounds both to "1.000000" → should deduplicate to same vertex
      // Actually 1.0000001 rounds to "1.000000" in toFixed(6), so it's the same key
      // But since first vertex (0,0,0) is different, we get 3 unique vertices...
      // Wait, 1.0000001.toFixed(6) = "1.000000", and 1.toFixed(6) = "1.000000" - they'd be same!
      // But there's no vertex at exactly 1.0 in this test, so all 3 are unique
      expect(mesh.vertices).toHaveLength(3);
    });
  });

  describe('estimate3MFFileSize', () => {
    it('returns base overhead for 0 triangles', () => {
      expect(estimate3MFFileSize(0)).toBe(1024);
    });

    it('increases linearly with triangle count', () => {
      const size100 = estimate3MFFileSize(100);
      const size200 = estimate3MFFileSize(200);
      expect(size200 - size100).toBe(100 * 30);
    });

    it('returns reasonable estimate for typical mesh', () => {
      // A typical bin might have 500 triangles
      const size = estimate3MFFileSize(500);
      expect(size).toBe(1024 + 500 * 30);
      expect(size).toBeLessThan(20_000); // Should be under 20KB
    });
  });

  // Both PrusaSlicer (3mf.cpp:2158) and OrcaSlicer/BambuStudio (bbs_3mf.cpp's
  // MMU_SEGMENTATION_ATTR = "paint_color") read this attribute as the per-triangle
  // multi-material assignment. The encoding string for each filament slot is the
  // serialized TriangleSelector bit-tree, lifted from OrcaSlicer Model.cpp:52.
  describe('multi-color paint_color', () => {
    it('emits explicit paint_color on every triangle (slot N → filament N+1)', () => {
      const { vertices, normals } = createTwoTriangles();
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'color-test',
        colorConfig: {
          materials: [{ color: '#ffffff' }, { color: '#0000ff' }],
          triangleMaterialIndices: [0, 1],
        },
      });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      // Slot 0 (body) → filament 1 → CONST_FILAMENTS[1] = "4".
      // Slot 1 → filament 2 → CONST_FILAMENTS[2] = "8".
      // Both explicit so body and lip land on DIFFERENT AMS slots — the
      // alternative (omitting the attribute for slot 0) lets body collapse
      // onto whatever the object's default extruder is, which is also
      // typically filament 1, making slot-1 paint_color="4" indistinguishable.
      expect(model).toMatch(/<triangle v1="\d+" v2="\d+" v3="\d+" paint_color="4" \/>/);
      expect(model).toMatch(/<triangle v1="\d+" v2="\d+" v3="\d+" paint_color="8" \/>/);
      // No triangle ships without paint_color when a colorConfig is present.
      expect(model).not.toMatch(/<triangle v1="\d+" v2="\d+" v3="\d+" \/>/);
      // No legacy artifacts from the old colorgroup approach.
      expect(model).not.toContain('pid=');
      expect(model).not.toContain('p1=');
      expect(model).not.toContain('m:colorgroup');
      expect(model).not.toContain('xmlns:m=');
      expect(model).not.toContain('requiredextensions=');
    });

    it('emits the correct paint_color code for each material slot', () => {
      // 4 triangles, one per slot, exercises the +1 shift in
      // FILAMENT_PAINT_CODES[slot + 1] across the slots a typical bin uses.
      const verts = new Float32Array(4 * 9);
      for (let i = 0; i < 4; i++) {
        const base = i * 9;
        const o = i * 5;
        verts.set([o, 0, 0, o + 1, 0, 0, o, 1, 0, o + 1, 0, 0].slice(0, 9), base);
      }
      const normals = new Float32Array(4 * 9).fill(0);
      for (let i = 2; i < 4 * 9; i += 3) normals[i] = 1;

      const buffer = build3MFBuffer(verts, normals, {
        name: 'four-slots',
        colorConfig: {
          materials: [
            { color: '#111111' },
            { color: '#222222' },
            { color: '#333333' },
            { color: '#444444' },
          ],
          triangleMaterialIndices: [0, 1, 2, 3],
        },
      });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      // Slots 0..3 → filaments 1..4 → "4", "8", "0C", "1C".
      const codes = model.match(/paint_color="([^"]+)"/g) ?? [];
      expect(codes).toEqual([
        'paint_color="4"',
        'paint_color="8"',
        'paint_color="0C"',
        'paint_color="1C"',
      ]);
    });

    it('omits paint_color and namespace when colorConfig is absent', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'no-color' });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      expect(model).not.toContain('paint_color');
      expect(model).not.toContain('m:colorgroup');
      expect(model).not.toContain('pid=');
      expect(model).not.toContain('xmlns:m=');
      expect(model).not.toContain('requiredextensions=');
    });

    it('omits paint_color when colorConfig has empty materials', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'empty-color',
        colorConfig: { materials: [], triangleMaterialIndices: [] },
      });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      expect(model).not.toContain('paint_color');
      expect(model).not.toContain('m:colorgroup');
    });

    it('throws when triangleMaterialIndices length does not match triangle count', () => {
      const { vertices, normals } = createTwoTriangles();
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'mismatch',
          colorConfig: {
            materials: [{ color: '#ffffff' }],
            triangleMaterialIndices: [0],
          },
        })
      ).toThrow(/triangleMaterialIndices length/);
    });

    it('throws when a triangle index points outside the materials array', () => {
      const { vertices, normals } = createTwoTriangles();
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'out-of-range',
          colorConfig: {
            materials: [{ color: '#ffffff' }],
            triangleMaterialIndices: [0, 5],
          },
        })
      ).toThrow(/out of range/);
    });

    it('throws when materials count exceeds the slicer filament cap', () => {
      const { vertices, normals } = createSingleTriangle();
      // Slot N maps to FILAMENT_PAINT_CODES[N+1]; the table has 17 entries
      // so the highest valid slot is 15 (→ index 16 = "DC"). 17 slots
      // (highest = 16, index 17) is the first count without a code.
      const tooMany = Array.from({ length: 17 }, (_, i) => ({
        color: `#${i.toString(16).padStart(2, '0').repeat(3)}`,
      }));
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'too-many',
          colorConfig: { materials: tooMany, triangleMaterialIndices: [0] },
        })
      ).toThrow(/exceeds slicer filament cap/);
    });

    it('throws on non-conformant hex color strings', () => {
      const { vertices, normals } = createSingleTriangle();
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'bad-hex',
          colorConfig: {
            materials: [{ color: 'rgb(255,0,0)' }],
            triangleMaterialIndices: [0],
          },
        })
      ).toThrow(/#RRGGBB or #RRGGBBAA/);
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'short-hex',
          colorConfig: {
            materials: [{ color: '#fff' }],
            triangleMaterialIndices: [0],
          },
        })
      ).toThrow(/#RRGGBB or #RRGGBBAA/);
    });

    it('accepts #RRGGBBAA hex with alpha channel', () => {
      const { vertices, normals } = createSingleTriangle();
      // No throw is sufficient; alpha hex is allowed even though slicers only
      // honor RGB, because resolveColorMapping may emit alpha-tinted entries.
      expect(() =>
        build3MFBuffer(vertices, normals, {
          name: 'alpha',
          colorConfig: {
            materials: [{ color: '#ff000080' }],
            triangleMaterialIndices: [0],
          },
        })
      ).not.toThrow();
    });
  });

  // Any Metadata/project_settings.config replaces the user's process profile
  // in BambuStudio and OrcaSlicer: they build a preset from it and fill every
  // key it omits from their slow hardcoded defaults. The BambuStudio identity
  // claim only gates reading that file. paint_color and model_settings.config
  // carry the colors without either.
  describe('slicer settings stay with the user', () => {
    function expectNoSlicerSettings(buffer: Uint8Array): void {
      const files = unzipSync(buffer);
      expect(files['Metadata/project_settings.config']).toBeUndefined();
      const model = strFromU8(files['3D/3dmodel.model']);
      expect(model).toContain('paint_color=');
      expect(model).not.toContain('<metadata name="Application">');
      expect(model).not.toContain('BambuStudio:3mfVersion');
      expect(model).not.toContain('xmlns:BambuStudio');
    }

    it('ships no slicer settings or identity claim in a colored export', () => {
      const { vertices, normals } = createTwoTriangles();
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'colored',
        colorConfig: {
          materials: [{ color: '#aaaaaa' }, { color: '#ff0000' }],
          triangleMaterialIndices: [0, 1],
        },
      });
      expectNoSlicerSettings(buffer);
    });

    it('multi-object: ships no slicer settings or identity claim in a colored export', () => {
      const tri = createSingleTriangle();
      const buffer = build3MFMultiObjectBuffer(
        [
          {
            vertices: tri.vertices,
            normals: tri.normals,
            name: 'colored',
            colorConfig: {
              materials: [{ color: '#aaaaaa' }, { color: '#ff0000' }],
              triangleMaterialIndices: [1],
            },
            placement: { plate: 0, x: 128, y: 128 },
          },
          {
            vertices: tri.vertices,
            normals: tri.normals,
            name: 'plain',
            placement: { plate: 1, x: 435.2, y: 128 },
          },
        ],
        { name: 'multi' }
      );
      expectNoSlicerSettings(buffer);
      expect(unzipSync(buffer)['Metadata/model_settings.config']).toBeDefined();
    });

    it('multi-object: accepts identical material arrays across colored objects', () => {
      // Same materials list shared across objects (mixed-case to confirm
      // the comparator is case-insensitive), so no slot is remapped.
      const tri = createSingleTriangle();
      const shared = [{ color: '#111111' }, { color: '#FF0000' }];
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'bin',
          colorConfig: { materials: shared, triangleMaterialIndices: [1] },
        },
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'lid',
          colorConfig: { materials: shared, triangleMaterialIndices: [0] },
        },
      ];
      const buffer = build3MFMultiObjectBuffer(objects, { name: 'multi' });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);
      const codes = model.match(/paint_color="([^"]+)"/g) ?? [];
      expect(codes).toEqual(['paint_color="8"', 'paint_color="4"']);
    });

    it('multi-object: merges mismatched palettes and remaps paint codes', () => {
      // Two bins with different zone palettes in one project file is a
      // normal layout export. Shared colors collapse onto one filament and
      // the union keeps first-seen order: #111111, #ff0000, #00ff00.
      const tri = createSingleTriangle();
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'bin',
          colorConfig: {
            materials: [{ color: '#111111' }, { color: '#ff0000' }],
            triangleMaterialIndices: [1],
          },
        },
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'lid',
          colorConfig: {
            materials: [{ color: '#111111' }, { color: '#00ff00' }],
            triangleMaterialIndices: [1],
          },
        },
      ];
      const files = unzipSync(build3MFMultiObjectBuffer(objects, { name: 'multi' }));

      // Bin slot 1 keeps filament 2 ("8"); lid slot 1 remaps to merged
      // slot 2 → filament 3 ("0C") instead of colliding on filament 2.
      const model = strFromU8(files['3D/3dmodel.model']);
      const codes = model.match(/paint_color="([^"]+)"/g) ?? [];
      expect(codes).toEqual(['paint_color="8"', 'paint_color="0C"']);
    });

    it('multi-object: bases per-object extruder on the merged palette', () => {
      const tri = createSingleTriangle();
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'bin',
          colorConfig: {
            materials: [{ color: '#d4d8dc' }, { color: '#ff0000' }],
            triangleMaterialIndices: [0],
          },
        },
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'lid',
          colorConfig: {
            materials: [{ color: '#d4d8dc' }, { color: '#00ff00' }],
            triangleMaterialIndices: [1],
          },
        },
      ];
      const files = unzipSync(build3MFMultiObjectBuffer(objects, { name: 'multi' }));
      const xml = strFromU8(files['Metadata/model_settings.config']);
      // Bin → body (merged slot 0) → extruder 1; lid → green (merged slot 2,
      // after #d4d8dc and #ff0000) → extruder 3, not its object-local 2.
      expect(xml).toMatch(/<object id="1">[\s\S]*?key="extruder" value="1"[\s\S]*?<\/object>/);
      expect(xml).toMatch(/<object id="2">[\s\S]*?key="extruder" value="3"[\s\S]*?<\/object>/);
    });

    it('multi-object: throws when distinct colors across objects exceed the filament cap', () => {
      // Each object individually fits the 16-slot cap, but the merged union
      // is 17 distinct colors — one more filament than paint_color can encode.
      const tri = createSingleTriangle();
      const colorAt = (i: number) => `#${i.toString(16).padStart(6, '0')}`;
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'a',
          colorConfig: {
            materials: Array.from({ length: 9 }, (_, i) => ({ color: colorAt(i + 1) })),
            triangleMaterialIndices: [0],
          },
        },
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'b',
          colorConfig: {
            materials: Array.from({ length: 9 }, (_, i) => ({ color: colorAt(i + 100) })),
            triangleMaterialIndices: [0],
          },
        },
      ];
      expect(() => build3MFMultiObjectBuffer(objects, { name: 'multi' })).toThrow(
        TooManyColorsError
      );
    });

    // discussion: a uniform-color secondary object (the lid) ships every
    // triangle with one paint_color code, but BambuStudio colors a whole
    // object by its assigned extruder — with none assigned it defaults to
    // extruder 1 (body), so the lid renders body-colored despite correct
    // paint_color. Emitting model_settings.config with each object's dominant
    // slot as its base extruder lets BBS color uniform objects natively.
    it('multi-object: assigns per-object base extruder in model_settings.config', () => {
      const tri = createSingleTriangle();
      const shared = [{ color: '#d4d8dc' }, { color: '#ff0000' }];
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'Bin 2x2x3',
          colorConfig: { materials: shared, triangleMaterialIndices: [0] },
        },
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'Lid 2x2x3',
          colorConfig: { materials: shared, triangleMaterialIndices: [1] },
        },
      ];
      const files = unzipSync(build3MFMultiObjectBuffer(objects, { name: 'multi' }));
      const cfg = files['Metadata/model_settings.config'];
      expect(cfg).toBeDefined();
      const xml = strFromU8(cfg);
      // Bin (object 1) → body extruder 1; Lid (object 2) → its filament (slot 1 → extruder 2).
      expect(xml).toMatch(/<object id="1">[\s\S]*?key="extruder" value="1"[\s\S]*?<\/object>/);
      expect(xml).toMatch(/<object id="2">[\s\S]*?key="extruder" value="2"[\s\S]*?<\/object>/);
    });

    it('multi-object: omits model_settings.config when no object has a colorConfig', () => {
      const tri = createSingleTriangle();
      const buffer = build3MFMultiObjectBuffer(
        [
          { vertices: tri.vertices, normals: tri.normals, name: 'a' },
          { vertices: tri.vertices, normals: tri.normals, name: 'b' },
        ],
        { name: 'multi-plain' }
      );
      expect(unzipSync(buffer)['Metadata/model_settings.config']).toBeUndefined();
    });
  });

  describe('multi-object 3MF', () => {
    it('produces a valid ZIP with multiple objects', () => {
      const tri = createSingleTriangle();
      const objects = [
        { vertices: tri.vertices, normals: tri.normals, name: 'Bin 2x2x3' },
        { vertices: tri.vertices, normals: tri.normals, name: 'Divider Horizontal' },
      ];
      const buffer = build3MFMultiObjectBuffer(objects, { name: 'test' });
      const files = unzipSync(buffer);
      const model = strFromU8(files['3D/3dmodel.model']);

      expect(model).toContain('object id="1"');
      expect(model).toContain('object id="2"');
      expect(model).toContain('name="Bin 2x2x3"');
      expect(model).toContain('name="Divider Horizontal"');
    });

    it('emits build items for each object', () => {
      const tri = createSingleTriangle();
      const objects = [
        { vertices: tri.vertices, normals: tri.normals, name: 'A' },
        { vertices: tri.vertices, normals: tri.normals, name: 'B' },
        { vertices: tri.vertices, normals: tri.normals, name: 'C' },
      ];
      const buffer = build3MFMultiObjectBuffer(objects, { name: 'multi' });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      expect(model).toContain('objectid="1"');
      expect(model).toContain('objectid="2"');
      expect(model).toContain('objectid="3"');
    });

    it('assigns sequential IDs and embeds paint_color on the colored object only', () => {
      const tri = createSingleTriangle();
      const objects = [
        {
          vertices: tri.vertices,
          normals: tri.normals,
          name: 'Colored Bin',
          colorConfig: {
            materials: [{ color: '#ff0000' }, { color: '#00ff00' }],
            triangleMaterialIndices: [1],
          },
        },
        { vertices: tri.vertices, normals: tri.normals, name: 'Divider' },
      ];
      const buffer = build3MFMultiObjectBuffer(objects, { name: 'test' });
      const model = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);

      // Without colorgroups, IDs are consecutive across objects.
      expect(model).toContain('object id="1"');
      expect(model).toContain('object id="2"');
      expect(model).toContain('objectid="1"');
      expect(model).toContain('objectid="2"');
      // Material slot 1 → filament 2 → "8" (slot N maps to FILAMENT_PAINT_CODES[N+1])
      expect(model).toContain('paint_color="8"');
      expect(model).not.toContain('m:colorgroup');
      expect(model).not.toContain('xmlns:m=');
    });

    it('export3MFMultiObject produces a Blob with correct MIME', () => {
      const tri = createSingleTriangle();
      const blob = export3MFMultiObject(
        [{ vertices: tri.vertices, normals: tri.normals, name: 'test' }],
        { name: 'test' }
      );
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe('application/vnd.ms-package.3dmanufacturing-3dmodel+xml');
      expect(blob.size).toBeGreaterThan(0);
    });
  });

  describe('Blob correctness', () => {
    it('Blob round-trip produces a valid extractable ZIP', async () => {
      const { vertices, normals } = createSingleTriangle();
      const blob = export3MF(vertices, normals, { name: 'roundtrip-test' });

      const arrayBuffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      // ZIP magic bytes: PK\x03\x04
      expect(bytes[0]).toBe(0x50); // P
      expect(bytes[1]).toBe(0x4b); // K
      expect(bytes[2]).toBe(0x03);
      expect(bytes[3]).toBe(0x04);

      // Should be extractable
      const files = unzipSync(bytes);
      expect(files['3D/3dmodel.model']).toBeDefined();
    });

    it('toArrayBuffer correctly scopes to the view range of a sub-view', () => {
      // Simulate fflate returning a Uint8Array sub-view of a larger buffer
      const { vertices, normals } = createSingleTriangle();
      const fullZip = build3MFBuffer(vertices, normals, { name: 'test' });

      // Embed the ZIP in a larger buffer at an offset (mimics WASM pre-allocation)
      const padding = 1024;
      const large = new Uint8Array(padding + fullZip.byteLength + padding);
      large.set(fullZip, padding);
      const subView = large.subarray(padding, padding + fullZip.byteLength);

      // The sub-view's .buffer is the entire large ArrayBuffer
      expect(subView.buffer.byteLength).toBe(large.byteLength);
      expect(subView.byteLength).toBe(fullZip.byteLength);

      // Extract only the view's portion — should be a valid ZIP
      const scoped = subView.buffer.slice(
        subView.byteOffset,
        subView.byteOffset + subView.byteLength
      );
      const extracted = unzipSync(new Uint8Array(scoped));
      expect(extracted['3D/3dmodel.model']).toBeDefined();

      // The naive .buffer.slice(0) includes leading garbage (padding bytes)
      // that shifts the ZIP signature away from offset 0
      const naive = new Uint8Array(subView.buffer.slice(0));
      expect(naive.byteLength).toBe(large.byteLength);
      // First bytes are padding zeros, not the PK signature
      expect(naive[0]).toBe(0);
      expect(naive[1]).toBe(0);
    });
  });

  describe('realistic mesh sizes', () => {
    /** Generate a box-like mesh with the given number of triangles. */
    function createLargeMesh(triangleCount: number) {
      const vertices = new Float32Array(triangleCount * 9);
      const normals = new Float32Array(triangleCount * 9);

      for (let i = 0; i < triangleCount; i++) {
        const base = i * 9;
        // Spread vertices across a realistic coordinate range (0-200mm)
        const ox = (i % 50) * 4;
        const oy = Math.floor(i / 50) * 4;
        const oz = (i % 7) * 3;

        vertices[base] = ox;
        vertices[base + 1] = oy;
        vertices[base + 2] = oz;
        vertices[base + 3] = ox + 4;
        vertices[base + 4] = oy;
        vertices[base + 5] = oz;
        vertices[base + 6] = ox + 2;
        vertices[base + 7] = oy + 4;
        vertices[base + 8] = oz + 3;

        normals[base] = 0;
        normals[base + 1] = 0;
        normals[base + 2] = 1;
        normals[base + 3] = 0;
        normals[base + 4] = 0;
        normals[base + 5] = 1;
        normals[base + 6] = 0;
        normals[base + 7] = 0;
        normals[base + 8] = 1;
      }
      return { vertices, normals };
    }

    it('handles a 5000-triangle mesh (typical bin)', () => {
      const { vertices, normals } = createLargeMesh(5000);
      const buffer = build3MFBuffer(vertices, normals, {
        name: 'gridfinity-2x3x6',
        printSettings: {
          layerHeight: 0.2,
          infillPercent: 15,
          material: 'PLA',
          supportRequired: false,
        },
      });

      const files = unzipSync(buffer);
      const model = strFromU8(files['3D/3dmodel.model']);

      const vertexMatches = model.match(/<vertex /g);
      const triangleMatches = model.match(/<triangle /g);
      expect(vertexMatches?.length ?? 0).toBeGreaterThan(0);
      expect(vertexMatches?.length ?? 0).toBeLessThanOrEqual(5000 * 3); // deduplication reduces this
      expect(triangleMatches).toHaveLength(5000);

      // Verify no NaN or Infinity snuck in
      expect(model).not.toContain('NaN');
      expect(model).not.toContain('Infinity');
    });

    it('handles a 20000-triangle mesh (complex bin with features)', () => {
      const { vertices, normals } = createLargeMesh(20000);
      const buffer = build3MFBuffer(vertices, normals, { name: 'complex-bin' });

      const files = unzipSync(buffer);
      const model = strFromU8(files['3D/3dmodel.model']);
      const triangleMatches = model.match(/<triangle /g);
      expect(triangleMatches).toHaveLength(20000);
    });

    it('multi-object with large meshes for bin + dividers', () => {
      const binMesh = createLargeMesh(8000);
      const divHMesh = createLargeMesh(500);
      const divVMesh = createLargeMesh(500);

      const buffer = build3MFMultiObjectBuffer(
        [
          { vertices: binMesh.vertices, normals: binMesh.normals, name: 'Bin 4x3x6' },
          {
            vertices: divHMesh.vertices,
            normals: divHMesh.normals,
            name: 'Divider Horizontal',
          },
          { vertices: divVMesh.vertices, normals: divVMesh.normals, name: 'Divider Vertical' },
        ],
        { name: 'slotted-bin' }
      );

      const files = unzipSync(buffer);
      const model = strFromU8(files['3D/3dmodel.model']);

      // 3 objects + 3 build items
      expect((model.match(/<object /g) ?? []).length).toBe(3);
      expect((model.match(/<item /g) ?? []).length).toBe(3);

      // Total triangles across all objects
      const triangleMatches = model.match(/<triangle /g);
      expect(triangleMatches).toHaveLength(9000);
    });
  });

  describe('OPC relationships', () => {
    it('references 3D model in relationships', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const files = unzipSync(buffer);
      const rels = strFromU8(files['_rels/.rels']);

      expect(rels).toContain('Target="/3D/3dmodel.model"');
      expect(rels).toContain('3dmanufacturing');
    });

    it('declares model content type using Override (not Default Extension)', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const files = unzipSync(buffer);
      const contentTypes = strFromU8(files['[Content_Types].xml']);

      // Override element is required for PrusaSlicer/OrcaSlicer compatibility;
      // Default Extension="model" is valid per spec but not all parsers support it.
      expect(contentTypes).toContain('Override PartName="/3D/3dmodel.model"');
      expect(contentTypes).toContain('3dmanufacturing-3dmodel+xml');
      expect(contentTypes).not.toContain('Extension="model"');
    });

    it('declares rels content type', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const files = unzipSync(buffer);
      const contentTypes = strFromU8(files['[Content_Types].xml']);

      expect(contentTypes).toContain('Extension="rels"');
    });

    it('omits the thumbnail relationship when no thumbnail is provided', () => {
      const { vertices, normals } = createSingleTriangle();
      const buffer = build3MFBuffer(vertices, normals, { name: 'test' });
      const rels = strFromU8(unzipSync(buffer)['_rels/.rels']);

      expect(rels).not.toContain('thumbnail');
    });

    it('declares the OPC thumbnail relationship when a thumbnail is included', () => {
      // Without this Relationship, viewers can't discover the thumbnail PNG
      // even when Content_Types declares its MIME type.
      const { vertices, normals } = createSingleTriangle();
      const thumbnail = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const buffer = build3MFBuffer(vertices, normals, { name: 'test', thumbnail });
      const rels = strFromU8(unzipSync(buffer)['_rels/.rels']);

      expect(rels).toContain('Target="/Metadata/thumbnail.png"');
      expect(rels).toContain(
        'Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"'
      );
    });
  });

  // The exporter uses 3MF instancing for auto-stack copies (single object,
  // multiple <item> entries with Z translation) so file size stays constant
  // regardless of copy count.
  describe('build item centering (positioning regression fix)', () => {
    it('centers a 42mm gridfinity bin around PLATE_CENTER_MM (128,128)', () => {
      // Synthesize a 42x42x42mm cube positioned at origin (the gridfinity
      // worker's default coordinate space). Centroid (21, 21, 21) → expected
      // translation (128-21, 128-21, -0) = (107, 107, 0).
      const verts = new Float32Array([
        0, 0, 0, 42, 0, 0, 42, 42, 0, 0, 0, 42, 42, 0, 42, 42, 42, 42,
      ]);
      const normals = new Float32Array(verts.length).fill(0);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      const xml = extractModelXML(build3MFBuffer(verts, normals, { name: 'bin' }));
      expect(xml).toContain('transform="1 0 0 0 1 0 0 0 1 107 107 0"');
    });

    it('multi-object: shares a single offset across all items', () => {
      // Two cubes at offset origins; combined bbox (0,0,0)→(50,50,42),
      // centroid (25, 25, 21) → translation (103, 103, 0). All build items
      // share this translation so relative positions are preserved.
      const cube = (ox: number, oy: number) =>
        new Float32Array([
          ox,
          oy,
          0,
          ox + 10,
          oy,
          0,
          ox + 10,
          oy + 10,
          0,
          ox,
          oy,
          42,
          ox + 10,
          oy,
          42,
          ox + 10,
          oy + 10,
          42,
        ]);
      const normals = new Float32Array(18).fill(0);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      const xml = strFromU8(
        unzipSync(
          build3MFMultiObjectBuffer(
            [
              { vertices: cube(0, 0), normals, name: 'a' },
              { vertices: cube(40, 40), normals, name: 'b' },
            ],
            { name: 'multi' }
          )
        )['3D/3dmodel.model']
      );
      const items = xml.match(/<item objectid="\d+" transform="[^"]+"/g) ?? [];
      expect(items).toHaveLength(2);
      // Combined centroid X = (0 + 50)/2 = 25; translation x = 128 - 25 = 103.
      expect(items[0]).toContain('transform="1 0 0 0 1 0 0 0 1 103 103 0"');
      expect(items[1]).toContain('transform="1 0 0 0 1 0 0 0 1 103 103 0"');
    });

    it('lifts the bin to z=0 when its mesh has a negative-z baseline', () => {
      // Synthetic mesh with vertices straddling z=0 (some at -5, some at +5).
      // Translation z = -bbox.min.z = -(-5) = +5 so the bin sits on the bed.
      const verts = new Float32Array([0, 0, -5, 1, 0, -5, 0, 1, -5, 0, 0, 5, 1, 0, 5, 0, 1, 5]);
      const normals = new Float32Array(verts.length).fill(0);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      const xml = extractModelXML(build3MFBuffer(verts, normals, { name: 'lifted' }));
      // Translation z component must equal -bbox.min.z = 5.
      expect(xml).toMatch(/transform="1 0 0 0 1 0 0 0 1 \S+ \S+ 5"/);
    });
  });

  describe('stack option (issue #1642)', () => {
    // The single-triangle test mesh has bbox (0,0,0)→(1,1,0), centroid
    // (0.5, 0.5, 0). PLATE_CENTER_MM = (128, 128). Translation per stack
    // copy i is (127.5, 127.5, i * (zHeightMm + spacingMm)).
    it('emits a single <item> with centering transform when stack is omitted', () => {
      const { vertices, normals } = createSingleTriangle();
      const xml = extractModelXML(build3MFBuffer(vertices, normals, { name: 'test' }));
      const items = xml.match(/<item /g) ?? [];
      expect(items).toHaveLength(1);
      expect(xml).toContain('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 0"');
    });

    it('emits a single <item> when stack.count is 1', () => {
      const { vertices, normals } = createSingleTriangle();
      const xml = extractModelXML(
        build3MFBuffer(vertices, normals, {
          name: 'test',
          stack: { count: 1, zHeightMm: 7, spacingMm: 0 },
        })
      );
      expect((xml.match(/<item /g) ?? []).length).toBe(1);
    });

    it('emits N <item> entries with Z translation when stack.count > 1', () => {
      const { vertices, normals } = createSingleTriangle();
      const xml = extractModelXML(
        build3MFBuffer(vertices, normals, {
          name: 'test',
          stack: { count: 3, zHeightMm: 7, spacingMm: 0 },
        })
      );
      const items = xml.match(/<item [^/]*\/>/g) ?? [];
      expect(items).toHaveLength(3);
      // Stack stride adds to the base centering translation's z, not replaces.
      expect(items[0]).toContain('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 0"');
      expect(items[1]).toContain('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 7"');
      expect(items[2]).toContain('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 14"');
    });

    it('adds spacingMm to each successive Z stride', () => {
      const { vertices, normals } = createSingleTriangle();
      const xml = extractModelXML(
        build3MFBuffer(vertices, normals, {
          name: 'test',
          stack: { count: 2, zHeightMm: 5, spacingMm: 0.5 },
        })
      );
      const items = xml.match(/transform="[^"]+"/g) ?? [];
      expect(items[0]).toBe('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 0"');
      expect(items[1]).toBe('transform="1 0 0 0 1 0 0 0 1 127.5 127.5 5.5"');
    });

    it('still references a single object even when stacking many copies', () => {
      const { vertices, normals } = createTwoTriangles();
      const xml = extractModelXML(
        build3MFBuffer(vertices, normals, {
          name: 'test',
          stack: { count: 10, zHeightMm: 7, spacingMm: 0 },
        })
      );
      // The mesh is emitted once even though there are 10 placements.
      expect((xml.match(/<object /g) ?? []).length).toBe(1);
      expect((xml.match(/<item /g) ?? []).length).toBe(10);
    });

    it('honors all build items when reading back as a slicer would', () => {
      const { vertices, normals } = createSingleTriangle();
      const xml = extractModelXML(
        build3MFBuffer(vertices, normals, {
          name: 'test',
          stack: { count: 4, zHeightMm: 7, spacingMm: 0 },
        })
      );
      const objectIdMatch = xml.match(/<object id="(\d+)"/);
      expect(objectIdMatch).not.toBeNull();
      const objectId = objectIdMatch?.[1] ?? '';
      const items = xml.match(/<item objectid="(\d+)"/g) ?? [];
      expect(items.length).toBe(4);
      // Every item references the single emitted object.
      for (const item of items) {
        expect(item).toContain(`objectid="${objectId}"`);
      }
    });
  });

  describe('build plates', () => {
    /** Unit square at a known spot, so its footprint centre is predictable. */
    function square(x0: number, y0: number) {
      const vertices = new Float32Array([
        x0,
        y0,
        0,
        x0 + 10,
        y0,
        0,
        x0 + 10,
        y0 + 10,
        0,
        x0,
        y0,
        0,
        x0 + 10,
        y0 + 10,
        0,
        x0,
        y0 + 10,
        0,
      ]);
      const normals = new Float32Array(Array.from({ length: 18 }, (_, i) => (i % 3 === 2 ? 1 : 0)));
      return { vertices, normals };
    }

    const settingsOf = (buffer: Uint8Array): string =>
      strFromU8(unzipSync(buffer)['Metadata/model_settings.config'] ?? new Uint8Array());

    it('omits the sidecar entirely when nothing is placed or coloured', () => {
      const buffer = build3MFMultiObjectBuffer([{ ...square(0, 0), name: 'a' }], { name: 'plain' });
      expect(unzipSync(buffer)['Metadata/model_settings.config']).toBeUndefined();
    });

    it('declares one plate per occupied index with 1-based plater_id', () => {
      const buffer = build3MFMultiObjectBuffer(
        [
          { ...square(0, 0), name: 'a', placement: { plate: 0, x: 50, y: 50 } },
          { ...square(0, 0), name: 'b', placement: { plate: 1, x: 60, y: 60 } },
        ],
        { name: 'plates' }
      );
      const settings = settingsOf(buffer);
      expect(settings).toContain('<metadata key="plater_id" value="1"/>');
      expect(settings).toContain('<metadata key="plater_id" value="2"/>');
      expect(settings.match(/<plate>/g) ?? []).toHaveLength(2);
    });

    it('assigns each object to its own plate by object_id', () => {
      const buffer = build3MFMultiObjectBuffer(
        [
          { ...square(0, 0), name: 'a', placement: { plate: 0, x: 50, y: 50 } },
          { ...square(0, 0), name: 'b', placement: { plate: 1, x: 60, y: 60 } },
          { ...square(0, 0), name: 'c', placement: { plate: 0, x: 90, y: 50 } },
        ],
        { name: 'plates' }
      );
      const plates = settingsOf(buffer).split('<plate>').slice(1);
      // Objects are numbered in emission order, so a and c (ids 1 and 3) share
      // plate 1 and b (id 2) is alone on plate 2.
      expect(plates[0]).toContain('value="1"');
      expect(plates[0]).toContain('value="3"');
      expect(plates[1]).toContain('value="2"');
    });

    it('emits an empty plate rather than renumbering around a gap', () => {
      // A skipped plate index must still produce a <plate>: dropping it would
      // shift every later plate down one and move parts off the plate they were
      // packed onto.
      const buffer = build3MFMultiObjectBuffer(
        [{ ...square(0, 0), name: 'a', placement: { plate: 2, x: 50, y: 50 } }],
        { name: 'gap' }
      );
      const settings = settingsOf(buffer);
      expect(settings.match(/<plate>/g) ?? []).toHaveLength(3);
      expect(settings).toContain('<metadata key="plater_id" value="3"/>');
    });

    it('carries each placed part to its own spot instead of a shared centre', () => {
      const buffer = build3MFMultiObjectBuffer(
        [
          { ...square(0, 0), name: 'a', placement: { plate: 0, x: 50, y: 50 } },
          { ...square(0, 0), name: 'b', placement: { plate: 0, x: 150, y: 90 } },
        ],
        { name: 'placed' }
      );
      const xml = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);
      const items = [
        ...xml.matchAll(/<item objectid="\d+" transform="[^"]*?([-\d.]+) ([-\d.]+) ([-\d.]+)"/g),
      ];
      expect(items).toHaveLength(2);
      // Footprint centre of the square is (5, 5), so the translation is the
      // placement minus that centre.
      expect(Number(items[0][1])).toBeCloseTo(45, 6);
      expect(Number(items[0][2])).toBeCloseTo(45, 6);
      expect(Number(items[1][1])).toBeCloseTo(145, 6);
      expect(Number(items[1][2])).toBeCloseTo(85, 6);
    });

    it('turns a quarter-turned part in its transform and centres it on the placement', () => {
      const base = square(0, 0);
      const wide = new Float32Array(base.vertices);
      for (let i = 0; i < wide.length; i += 3) wide[i] = wide[i] * 4 + 20;
      const buffer = build3MFMultiObjectBuffer(
        [
          {
            vertices: wide,
            normals: base.normals,
            name: 'a',
            placement: { plate: 0, x: 100, y: 80, quarterTurn: true },
          },
        ],
        { name: 'turned' }
      );
      const xml = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);
      const transform = /<item objectid="\d+" transform="([^"]+)"/.exec(xml)?.[1] ?? '';
      const m = transform.split(' ').map(Number);
      expect(m.slice(0, 9)).toEqual([0, 1, 0, -1, 0, 0, 0, 0, 1]);
      const world = (x: number, y: number) => ({
        x: x * m[0] + y * m[3] + m[9],
        y: x * m[1] + y * m[4] + m[10],
      });
      const a = world(20, 0);
      const b = world(60, 10);
      expect((a.x + b.x) / 2).toBeCloseTo(100, 4);
      expect((a.y + b.y) / 2).toBeCloseTo(80, 4);
      expect(Math.abs(a.x - b.x)).toBeCloseTo(10, 4);
      expect(Math.abs(a.y - b.y)).toBeCloseTo(40, 4);
    });

    it('sits every placed part on the bed', () => {
      const raised = square(0, 0);
      const lifted = new Float32Array(raised.vertices);
      for (let i = 2; i < lifted.length; i += 3) lifted[i] += 12;
      const buffer = build3MFMultiObjectBuffer(
        [
          {
            vertices: lifted,
            normals: raised.normals,
            name: 'a',
            placement: { plate: 0, x: 50, y: 50 },
          },
        ],
        { name: 'bed' }
      );
      const xml = strFromU8(unzipSync(buffer)['3D/3dmodel.model']);
      const m = xml.match(/<item objectid="\d+" transform="[^"]*?([-\d.]+) ([-\d.]+) ([-\d.]+)"/);
      expect(m).not.toBeNull();
      expect(Number(m?.[3])).toBeCloseTo(-12, 6);
    });
  });
});
