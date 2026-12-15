import { describe, expect, it } from 'vitest';
import type { CheckFinding } from '@/agent/contract';
import { baseplateScreen } from '@/agent/contract/baseplateScreen';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { baseplateOnScreen, baseplateScreenOf, plateWarningFinding } from './baseplateScreen';

type Page = Parameters<typeof baseplateScreenOf>[0];

const mesh = (error: string | null) => ({
  vertices: null,
  normals: null,
  indices: null,
  edgeVertices: null,
  error,
  timingMs: 0,
});

function page(overrides: Partial<Page> = {}): Page {
  return {
    wasmStatus: 'ready',
    generation: { status: 'complete', mesh: mesh(null), epoch: 3 },
    previewParams: null,
    previewGridShift: null,
    previewLowProfile: null,
    ...overrides,
  };
}

const warned: CheckFinding = { code: 'paddingIgnored', severity: 'warning' };

describe('baseplateScreenOf', () => {
  it('reads a complete build as the current settings, with the findings', () => {
    const screen = baseplateScreenOf(page(), [warned]);
    expect(screen).toEqual({ build: 'built', failure: null, findings: [warned] });
    expect(baseplateScreen.safeParse(screen).success).toBe(true);
  });

  it('reads a build that runs or has not started as building', () => {
    for (const status of ['generating', 'idle'] as const) {
      const generation = { status, mesh: null, epoch: 3 };
      expect(baseplateScreenOf(page({ generation }), []).build).toBe('building');
    }
  });

  it('gives a failed build its message, cut to the schema, or no failure without one', () => {
    const long = 'x'.repeat(400);
    const failed = baseplateScreenOf(
      page({ generation: { status: 'error', mesh: mesh(long), epoch: 3 } }),
      []
    );
    expect(failed.build).toBe('failed');
    expect(failed.failure).toEqual({ message: 'x'.repeat(300), engine: false });
    expect(baseplateScreen.safeParse(failed).success).toBe(true);
    const bare = page({ generation: { status: 'error', mesh: null, epoch: 3 } });
    expect(baseplateScreenOf(bare, [])).toMatchObject({ build: 'failed', failure: null });
  });

  it('reads an engine that did not load as a failure that no setting causes, before all else', () => {
    for (const wasmStatus of ['error', 'unsupported'] as const) {
      const screen = baseplateScreenOf(
        page({ wasmStatus, previewParams: DEFAULT_BASEPLATE_PARAMS }),
        [warned]
      );
      expect(screen).toMatchObject({ build: 'failed', failure: { engine: true } });
    }
  });

  it('reads a preview of a proposal as one, whatever its build does', () => {
    const shown = [
      { previewParams: DEFAULT_BASEPLATE_PARAMS },
      { previewGridShift: { x: 3, y: 0 } },
      { previewLowProfile: true },
    ];
    for (const preview of shown) {
      const failing = { generation: { status: 'error' as const, mesh: mesh('No'), epoch: 3 } };
      expect(baseplateScreenOf(page({ ...preview, ...failing }), [warned])).toEqual({
        build: 'proposal',
        failure: null,
        findings: [warned],
      });
    }
  });
});

describe('baseplateOnScreen', () => {
  it('gives a failed build first, then warnings when a finding shows, and nothing else', () => {
    const failed = baseplateScreenOf(page({ wasmStatus: 'error' }), [warned]);
    expect(baseplateOnScreen(failed)).toBe('failedBuild');
    expect(baseplateOnScreen(baseplateScreenOf(page(), [warned]))).toBe('warnings');
    expect(baseplateOnScreen(baseplateScreenOf(page(), []))).toBeUndefined();
    expect(baseplateOnScreen(null)).toBeUndefined();
  });
});

describe('plateWarningFinding', () => {
  it('words each panel warning as a check finding that the contract takes', () => {
    const findings = [
      plateWarningFinding({ kind: 'shapedPaddingIgnored' }),
      plateWarningFinding({ kind: 'stackPrint', status: 'singlePlate', maxPrintHeightMm: 250 }),
      plateWarningFinding({ kind: 'stackPrint', status: 'plateTooTall', maxPrintHeightMm: 249.6 }),
      plateWarningFinding({ kind: 'snapClipTooThin' }),
      plateWarningFinding({ kind: 'seamsWithoutConnector' }),
      plateWarningFinding({ kind: 'mountMagnetsTooDeep', diameterMm: 6.5, maxMm: 2.84 }),
    ];
    expect(findings).toEqual([
      { code: 'paddingIgnored', severity: 'warning' },
      { code: 'stackPrintBlocked', severity: 'warning', key: 'singlePlate' },
      { code: 'stackPrintBlocked', severity: 'problem', key: 'plateTooTall', mm: 250 },
      { code: 'snapClipTooThin', severity: 'warning' },
      { code: 'seamsWithoutConnector', severity: 'warning' },
      { code: 'mountMagnetsTooDeep', severity: 'warning', mm: 2.8 },
    ]);
    const screen = { build: 'built', failure: null, findings };
    expect(baseplateScreen.safeParse(screen).success).toBe(true);
  });
});
