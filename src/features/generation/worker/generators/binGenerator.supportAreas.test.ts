// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { supportAreas } from '@/shared/utils/supportAreas';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

/** The area that hangs, in mm² as seen from above. */
function hanging(params: Partial<BinParams>): number {
  const { vertices, indices } = getGenerateBin()(buildParams(params));
  const found = supportAreas({ vertices, indices });
  let sum = 0;
  for (let i = 0; i < found.length; i += 9) {
    const [ax, ay, , bx, by, , cx, cy] = found.subarray(i, i + 9);
    sum += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
  }
  return sum;
}

const { base, label, scoop, overhang, handles } = DEFAULT_BIN_PARAMS;
const BIN = { width: 2, depth: 2, height: 4 };

describe('where a bin needs supports', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  it.each<[string, Partial<BinParams>]>([
    ['a plain bin with a stacking lip', { base: { ...base, stackingLip: true } }],
    ['magnet and screw holes', { base: { ...base, style: 'magnet_and_screw' } }],
    [
      'label tabs and a scoop',
      { label: { ...label, enabled: true }, scoop: { ...scoop, enabled: true } },
    ],
  ])('finds nothing on %s', (_name, params) => {
    expect(hanging({ ...BIN, ...params })).toBe(0);
  });

  it('finds an overhang that no foot is under', () => {
    const wide = { ...overhang, enabled: true, left: 15, right: 0, front: 0, back: 0 };
    const without = hanging({ ...BIN, overhang: { ...wide, feet: false } });
    expect(without).toBeGreaterThan(900);
    expect(without).toBeLessThan(15 * 84);
    expect(hanging({ ...BIN, overhang: { ...wide, feet: true } })).toBeLessThan(without / 4);
  });

  it('finds the floor of a bin that stands on its rim like a lid', () => {
    expect(hanging({ ...BIN, base: { ...base, style: 'lid' } })).toBeGreaterThan(4000);
  });

  it('finds the top of a wide handle', () => {
    expect(hanging({ ...BIN, height: 6, handles: { ...handles, enabled: true } })).toBeGreaterThan(
      50
    );
  });
});
