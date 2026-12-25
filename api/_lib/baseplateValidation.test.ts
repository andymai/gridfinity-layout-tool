import { describe, it, expect } from 'vitest';
import { validateBaseplateShare } from './baseplateValidation.js';

const validParams = {
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
};

function validate(params: Record<string, unknown>) {
  return validateBaseplateShare({ type: 'baseplate', version: 1, params }, 1000);
}

describe('validateBaseplateShare', () => {
  it('accepts a minimal valid payload', () => {
    const result = validate(validParams);
    expect(result.valid).toBe(true);
  });

  it('accepts a corner radius past 200 mm, which a large plate can take', () => {
    expect(validate({ ...validParams, cornerRadius: 250 }).valid).toBe(true);
    expect(validate({ ...validParams, cornerRadii: { tl: 250, tr: 0, bl: 0, br: 0 } }).valid).toBe(
      true
    );
    expect(validate({ ...validParams, cornerRadius: 5101 }).valid).toBe(false);
  });

  it('keeps a two-decimal magnet diameter as sent', () => {
    const result = validate({ ...validParams, magnetHoles: true, magnetDiameter: 6.45 });
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.payload.params.magnetDiameter).toBe(6.45);
  });

  it('drops keys outside the allowlist', () => {
    const result = validate({ ...validParams, __proto__: {}, evil: 1 });
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.payload.params).not.toHaveProperty('evil');
  });

  describe('optional settings', () => {
    it('preserves pop-out holes through the server payload', () => {
      const result = validate({ ...validParams, magnetHoles: true, magnetPopOutHoles: true });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params.magnetPopOutHoles).toBe(true);
    });

    it('drops a malformed pop-out holes setting', () => {
      const result = validate({ ...validParams, magnetPopOutHoles: 'yes' });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params).not.toHaveProperty('magnetPopOutHoles');
    });

    it('keeps well-formed optional settings', () => {
      const optional = {
        syncWithLayout: true,
        overTile: false,
        connectorStyle: 'puzzle',
        paddingAnchor: 'tl',
        fractionalEdgeX: 'end',
        stackPrint: { enabled: true, gapMm: 0.3, copies: 4 },
      };
      const result = validate({ ...validParams, ...optional });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params).toMatchObject(optional);
    });

    it('drops malformed optional settings without rejecting the plate', () => {
      const result = validate({
        ...validParams,
        syncWithLayout: 'yes',
        overTile: 1,
        connectorStyle: 'zigzag',
        paddingAnchor: 'x'.repeat(200),
        fractionalEdgeX: 'middle',
        stackPrint: { enabled: true, gapMm: 'bad' },
      });
      expect(result.valid).toBe(true);
      if (result.valid) {
        for (const key of [
          'syncWithLayout',
          'overTile',
          'connectorStyle',
          'paddingAnchor',
          'fractionalEdgeX',
          'stackPrint',
        ]) {
          expect(result.payload.params).not.toHaveProperty(key);
        }
      }
    });

    it('drops a stack-print setting outside the bounds the client clamps to', () => {
      for (const stackPrint of [
        { enabled: true, gapMm: 5 },
        { enabled: true, copies: 0 },
        { enabled: true, copies: 2.5 },
        { gapMm: 0.3 },
        { enabled: true, extra: 1 },
      ]) {
        const result = validate({ ...validParams, stackPrint });
        expect(result.valid).toBe(true);
        if (result.valid) expect(result.payload.params).not.toHaveProperty('stackPrint');
      }
    });
  });

  describe('splitOverride (#3115)', () => {
    it('accepts a well-formed plan and preserves it through the allowlist', () => {
      const result = validate({ ...validParams, splitOverride: { cols: [6, 4], rows: [8] } });
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.payload.params.splitOverride).toEqual({ cols: [6, 4], rows: [8] });
      }
    });

    it('rejects a non-object plan', () => {
      const result = validate({ ...validParams, splitOverride: 'all of it' });
      expect(result.valid).toBe(false);
    });

    it('rejects an axis that is not an array', () => {
      const result = validate({ ...validParams, splitOverride: { cols: 6, rows: [8] } });
      expect(result.valid).toBe(false);
    });

    it('rejects an empty axis', () => {
      const result = validate({ ...validParams, splitOverride: { cols: [], rows: [8] } });
      expect(result.valid).toBe(false);
    });

    // The array length drives how many pieces the BREP worker is asked to build,
    // so an unbounded plan is a resource exhaustion vector, not just bad data.
    it('rejects a plan with more chunks than any legal plate could have', () => {
      const result = validate({
        ...validParams,
        splitOverride: { cols: new Array<number>(101).fill(1), rows: [8] },
      });
      expect(result.valid).toBe(false);
    });

    it('rejects a non-numeric or out-of-range chunk size', () => {
      expect(validate({ ...validParams, splitOverride: { cols: ['6'], rows: [8] } }).valid).toBe(
        false
      );
      expect(validate({ ...validParams, splitOverride: { cols: [0], rows: [8] } }).valid).toBe(
        false
      );
      expect(validate({ ...validParams, splitOverride: { cols: [999], rows: [8] } }).valid).toBe(
        false
      );
    });

    // The server has no reliable view of the plate's dimensions, so summing is
    // deliberately the client's job (`normalizeSplitOverride`) — a plan that
    // doesn't fit is dropped at resolve time rather than rejected on sync,
    // which would fail the whole save over a recoverable mismatch.
    it('accepts a plan whose sizes do not match any particular plate', () => {
      const result = validate({ ...validParams, splitOverride: { cols: [1, 1], rows: [1] } });
      expect(result.valid).toBe(true);
    });
  });

  describe('mountMagnets', () => {
    const mountMagnets = { enabled: true, diameter: 6.5, depth: 2.5, perPiece: 4, chamfer: true };

    it('accepts and keeps a valid config', () => {
      const result = validate({ ...validParams, mountMagnets });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params.mountMagnets).toEqual(mountMagnets);
    });

    it('keeps a two-decimal diameter as sent', () => {
      const result = validate({
        ...validParams,
        mountMagnets: { ...mountMagnets, diameter: 6.45 },
      });
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.payload.params.mountMagnets).toEqual({ ...mountMagnets, diameter: 6.45 });
      }
    });

    it('preserves optional crush ribs through the server payload', () => {
      const ribbed = { ...mountMagnets, crushRibs: true };
      const result = validate({ ...validParams, mountMagnets: ribbed });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params.mountMagnets).toEqual(ribbed);
    });

    it('drops a malformed config without rejecting the plate', () => {
      for (const bad of [
        { ...mountMagnets, diameter: 7 },
        { ...mountMagnets, depth: 3 },
        { ...mountMagnets, perPiece: 2.5 },
        { ...mountMagnets, perPiece: 65 },
        { ...mountMagnets, chamfer: 'yes' },
        { ...mountMagnets, crushRibs: 'yes' },
        { ...mountMagnets, extra: 1 },
        { diameter: 6.5, depth: 2 },
        { enabled: true },
        'on',
      ]) {
        const result = validate({ ...validParams, mountMagnets: bad });
        expect(result.valid).toBe(true);
        if (result.valid) expect(result.payload.params).not.toHaveProperty('mountMagnets');
      }
    });
  });

  describe('screwHoles (#3425)', () => {
    const screwHoles = {
      enabled: true,
      diameter: 3.4,
      headStyle: 'countersink',
      headDiameter: 8,
      counterboreDepth: 3,
      screwsPerPiece: 4,
      edgeInsetCells: 1,
      cellCorner: 'inner',
    };

    it('accepts a fully specified object and preserves it through the allowlist', () => {
      const result = validate({ ...validParams, screwHoles });
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params.screwHoles).toEqual(screwHoles);
    });

    it('accepts an object carrying only the required fields', () => {
      const result = validate({
        ...validParams,
        screwHoles: { enabled: false, diameter: 3.4, headStyle: 'counterbore' },
      });
      expect(result.valid).toBe(true);
    });

    // Plates saved before the field existed must keep syncing untouched.
    it('accepts a payload with no screwHoles at all', () => {
      const result = validate(validParams);
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.payload.params).not.toHaveProperty('screwHoles');
    });

    it('rejects a non-object', () => {
      expect(validate({ ...validParams, screwHoles: 'yes please' }).valid).toBe(false);
      expect(validate({ ...validParams, screwHoles: [screwHoles] }).valid).toBe(false);
    });

    // The nested object is closed, so an attacker cannot smuggle bulk through it.
    it('rejects an unknown nested key', () => {
      expect(validate({ ...validParams, screwHoles: { ...screwHoles, evil: 1 } }).valid).toBe(
        false
      );
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, padding: 'x'.repeat(1000) } }).valid
      ).toBe(false);
    });

    it('rejects a missing or mistyped enabled flag', () => {
      const { enabled: _enabled, ...withoutEnabled } = screwHoles;
      expect(validate({ ...validParams, screwHoles: withoutEnabled }).valid).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, enabled: 'true' } }).valid
      ).toBe(false);
    });

    it('rejects a missing, mistyped or out-of-range diameter', () => {
      const { diameter: _diameter, ...withoutDiameter } = screwHoles;
      expect(validate({ ...validParams, screwHoles: withoutDiameter }).valid).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, diameter: '3.4' } }).valid
      ).toBe(false);
      expect(validate({ ...validParams, screwHoles: { ...screwHoles, diameter: 1.9 } }).valid).toBe(
        false
      );
      expect(validate({ ...validParams, screwHoles: { ...screwHoles, diameter: 8.1 } }).valid).toBe(
        false
      );
    });

    it('rejects a missing or unrecognized head style', () => {
      const { headStyle: _headStyle, ...withoutHeadStyle } = screwHoles;
      expect(validate({ ...validParams, screwHoles: withoutHeadStyle }).valid).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, headStyle: 'plain' } }).valid
      ).toBe(false);
      expect(validate({ ...validParams, screwHoles: { ...screwHoles, headStyle: 1 } }).valid).toBe(
        false
      );
    });

    it('rejects a mistyped or out-of-range head diameter', () => {
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, headDiameter: '8' } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, headDiameter: 2.9 } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, headDiameter: 16.1 } }).valid
      ).toBe(false);
    });

    // The recess sets the pad the plate grows under a floor-sited screw, so an
    // unbounded depth is an unbounded printed plate, not just bad data.
    it('rejects a mistyped or out-of-range counterbore depth', () => {
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, counterboreDepth: '3' } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, counterboreDepth: -0.1 } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, counterboreDepth: 1e6 } }).valid
      ).toBe(false);
    });

    // Each screw is a boolean cut on every split piece, so the count is a
    // resource bound rather than a preference.
    it('rejects a fractional or out-of-range screw count', () => {
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, screwsPerPiece: 2.5 } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, screwsPerPiece: 0 } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, screwsPerPiece: 9 } }).valid
      ).toBe(false);
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, screwsPerPiece: '4' } }).valid
      ).toBe(false);
    });

    it('rejects a fractional or out-of-range edge inset, and an unknown cell corner', () => {
      for (const edgeInsetCells of [0.5, -1, 5, '1']) {
        expect(
          validate({ ...validParams, screwHoles: { ...screwHoles, edgeInsetCells } }).valid
        ).toBe(false);
      }
      expect(
        validate({ ...validParams, screwHoles: { ...screwHoles, cellCorner: 'diagonal' } }).valid
      ).toBe(false);
    });
  });
});

describe('magnet press-fit options', () => {
  it('keeps the two booleans when present and drops them when absent', () => {
    const on = validate({ ...validParams, magnetCrushRibs: true, magnetChamfer: true });
    expect(on.valid).toBe(true);
    if (on.valid) {
      expect(on.payload.params.magnetCrushRibs).toBe(true);
      expect(on.payload.params.magnetChamfer).toBe(true);
    }
    const off = validate({ ...validParams });
    expect(off.valid).toBe(true);
    if (off.valid) {
      expect(off.payload.params).not.toHaveProperty('magnetCrushRibs');
      expect(off.payload.params).not.toHaveProperty('magnetChamfer');
    }
  });

  it('keeps a magnet clearance from 0 to 1 and refuses others', () => {
    const kept = validate({ ...validParams, magnetClearance: 0.35 });
    expect(kept.valid).toBe(true);
    if (kept.valid) expect(kept.payload.params.magnetClearance).toBe(0.35);
    for (const magnetClearance of [-0.1, 1.1, '0.5']) {
      expect(validate({ ...validParams, magnetClearance }).valid).toBe(false);
    }
  });

  it('rejects a non-boolean', () => {
    for (const key of ['magnetCrushRibs', 'magnetChamfer']) {
      const result = validate({ ...validParams, [key]: 'yes' });
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.error.message).toContain(key);
    }
  });
});
