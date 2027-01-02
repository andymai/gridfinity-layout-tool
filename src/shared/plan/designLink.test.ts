import { describe, expect, it } from 'vitest';
import { familyOf, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout } from '@/shared/toolSets/generateToolSet';
import { compactToolSets } from '@/shared/toolSets/linkedSets';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { expectErr, expectOk } from '@/test/testUtils';
import {
  DESIGN_EXPORT_FORMATS,
  DESIGN_LINK_MAX_CHARS,
  decodeDesignLink,
  designExportFormat,
  designLinkFrom,
  designLinkUrl,
  encodeDesignLink,
} from './designLink';

const design = { name: 'Screw tray', params: { width: 2, depth: 1, height: 3 } };

describe('design link', () => {
  it('carries a design file through a link', async () => {
    const encoded = expectOk(encodeDesignLink(design));
    expect(encoded).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(JSON.parse(expectOk(await decodeDesignLink(encoded)))).toEqual({
      type: 'gridfinity-bin-design',
      version: '1.0',
      ...design,
    });
  });

  it('gives the same link for the same design', () => {
    expect(encodeDesignLink(design)).toEqual(encodeDesignLink(structuredClone(design)));
  });

  it('asks for the export dialog in the query, which the hash of the design follows', () => {
    const plain = expectOk(designLinkUrl('https://example.test', design));
    const stepLink = expectOk(designLinkUrl('https://example.test', design, 'step'));
    expect(stepLink).toBe(plain.replace('/designer#', '/designer?export=step#'));
    expect(designExportFormat(new URL(stepLink).search)).toBe('step');
    expect(new URL(stepLink).hash).toBe(new URL(plain).hash);
    for (const format of DESIGN_EXPORT_FORMATS) {
      expect(designExportFormat(`?id=one&export=${format}`)).toBe(format);
    }
    for (const search of ['', '?export=', '?export=obj', '?export=STL', '?exports=stl']) {
      expect(designExportFormat(search)).toBeNull();
    }
  });

  it('says in the query that a phone sent it', () => {
    const link = expectOk(designLinkUrl('https://example.test', design, 'stl', 'phone'));
    expect(link).toContain('/designer?export=stl&from=phone#design=');
    expect(designLinkFrom(new URL(link).search)).toBe('phone');
    expect(designLinkFrom('')).toBe('other');
    expect(designLinkFrom('?from=your-2026')).toBe('other');
  });

  it('opens the bin designer', () => {
    expect(expectOk(designLinkUrl('https://example.test', design))).toMatch(
      /^https:\/\/example\.test\/designer#design=v1\./
    );
  });

  it('refuses a design that is too large for a link', () => {
    const noise = Array.from({ length: 4000 }, (_, i) => (i * 2654435761) % 4294967296);
    const error = expectErr(encodeDesignLink({ name: 'Big', params: { noise } }));
    expect(error.kind).toBe('too-large');
    expect(error.chars).toBeGreaterThan(DESIGN_LINK_MAX_CHARS);
  });

  it('refuses text that deflates small but is past what a link may inflate to', () => {
    const repeated = encodeDesignLink({ name: 'Big', params: { note: 'a'.repeat(300_000) } });
    expect(expectErr(repeated).kind).toBe('too-large');
  });

  it('refuses a damaged link and a link from a newer app', async () => {
    expect(expectErr(await decodeDesignLink('nonsense'))).toEqual({ kind: 'malformed' });
    expect(expectErr(await decodeDesignLink('v1.AAAA'))).toEqual({ kind: 'malformed' });
    expect(expectErr(await decodeDesignLink(`v1.${'A'.repeat(DESIGN_LINK_MAX_CHARS)}`))).toEqual({
      kind: 'malformed',
    });
    expect(expectErr(await decodeDesignLink('v4.AAAA'))).toEqual({
      kind: 'newer-version',
      version: 4,
    });
  });
});

describe('design link with tool sets', () => {
  const spec: ToolSetSpec = {
    family: 'combinationWrench',
    units: 'metric',
    sizes: ['8', '10', '13', '17', '19'],
    style: 'flat',
    clearanceMm: 0.4,
    labelSizeMm: 5,
    fingerChannel: true,
  };
  const made = generateToolSet(spec, TOOL_FAMILIES[spec.family], {
    setId: 'S',
    idFor: (() => {
      let count = 0;
      return () => `S-${(count += 1)}`;
    })(),
    names: { pocket: (size) => `${size} mm wrench`, channel: 'Finger channel' },
    maxWidthMm: 246,
  });
  const cutouts = (made?.cutouts ?? []).map((part, zIndex) => ({
    ...shiftCutout(part, 3, 3),
    zIndex,
  }));
  const whole = { name: 'Wrench tray', params: { width: 6, cutouts, cutoutToolSets: { S: spec } } };
  const compact = compactToolSets(whole.params);

  it('writes a version 2 link that holds the recipe and not the parts', async () => {
    if (compact === null) throw new Error('expected a compact form');
    const raw = expectOk(encodeDesignLink(whole));
    const short = expectOk(
      encodeDesignLink({ name: whole.name, params: compact.params, toolSets: compact.sets })
    );
    expect(raw).toMatch(/^v1\./);
    expect(short).toMatch(/^v2\./);
    expect(short.length * 4).toBeLessThan(raw.length);
    expect(JSON.parse(expectOk(await decodeDesignLink(short)))).toEqual(
      JSON.parse(expectOk(await decodeDesignLink(raw)))
    );
  });

  it('writes a version 3 link only for a recipe with measured widths', async () => {
    const plain: ToolSetSpec = {
      ...spec,
      family: 'driveSocket',
      drive: '3/8',
      length: 'standard',
      sizes: ['13', '15'],
      fingerChannel: false,
    };
    const measured: ToolSetSpec = { ...plain, diametersMm: { '15': 20.2 } };
    for (const [recipe, version, widths] of [
      [plain, /^v2\./, [20, 24]],
      [measured, /^v3\./, [20, 20.2]],
    ] as const) {
      let count = 0;
      const set = generateToolSet(recipe, familyOf(recipe), {
        setId: 'S',
        idFor: () => `S-${(count += 1)}`,
        names: { pocket: (size) => `${size} mm socket`, channel: 'Finger channel' },
      });
      const params = { cutouts: set?.cutouts ?? [], cutoutToolSets: { S: recipe } };
      const short = compactToolSets(params);
      if (short === null) throw new Error('expected a compact form');
      const link = expectOk(
        encodeDesignLink({ name: 'Sockets', params: short.params, toolSets: short.sets })
      );
      expect(link).toMatch(version);
      const file = JSON.parse(expectOk(await decodeDesignLink(link))) as { params: typeof params };
      expect(file.params).toEqual(params);
      const holes = file.params.cutouts.filter((part) => part.shape === 'circle');
      expect(holes.map((hole) => hole.width)).toEqual(widths);
    }
  });

  it('refuses a version 2 link whose sets do not match its recipes', async () => {
    if (compact === null) throw new Error('expected a compact form');
    const bad = encodeDesignLink({
      name: whole.name,
      params: compact.params,
      toolSets: [{ ...compact.sets[0], id: 'other' }],
    });
    expect(expectErr(await decodeDesignLink(expectOk(bad)))).toEqual({ kind: 'malformed' });
  });

  it('reads a version 2 link with no sets as a plain design file', async () => {
    const link = expectOk(encodeDesignLink({ ...design, toolSets: [] }));
    expect(link).toMatch(/^v2\./);
    expect(JSON.parse(expectOk(await decodeDesignLink(link)))).toEqual({
      type: 'gridfinity-bin-design',
      version: '1.0',
      ...design,
    });
  });
});
