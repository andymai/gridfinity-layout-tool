import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { KNIFE_SLOT_DEFAULT_CHAMFER, knifeSlotDimensions } from '@/features/bin-designer/types';
import { KNIFE_SLOT_PRESETS } from '@/features/bin-designer/components/panel/CutoutsSection/knifeSlotPresets';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { CutoutKnifeControls } from '@/features/bin-designer/components/CutoutWorkspace/CutoutKnifeControls';
import { knifeExitSide, knifeOpenEndForExit, knifeSlotWallExits } from '@/shared/utils/lipGapPlan';
import type { KnifeSlotHandleSide } from './knifeSlotCutout';
import { KNIFE_SLOT_HANDLE_SIDES, knifeSlotCutout } from './knifeSlotCutout';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => key,
}));

function build(
  presetId: string,
  handleSide: KnifeSlotHandleSide = 'end',
  quarterTurns = 0,
  x = 20,
  y = 20
): Cutout {
  const cutout = knifeSlotCutout({ id: 'k1', presetId, handleSide, x, y, quarterTurns });
  if (!cutout) throw new Error(`no preset ${presetId}`);
  return cutout;
}

function solidParams(cutout: Cutout): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 6,
    depth: 6,
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts: [cutout],
  };
}

describe('knifeSlotCutout', () => {
  it('sizes a Santoku 7" slot at 190 x 3.5 mm, 50 mm deep', () => {
    const cutout = build('santoku7');
    expect(cutout).toMatchObject({
      shape: 'knifeSlot',
      x: 20,
      y: 20,
      width: 190,
      depth: 3.5,
      cutDepth: 50,
      rotation: 0,
      chamferWidth: KNIFE_SLOT_DEFAULT_CHAMFER,
    });
    expect(cutout.knife?.presetId).toBe('santoku7');
    expect(cutout.knife?.openEnd).toBe('end');
  });

  it.each(KNIFE_SLOT_PRESETS.map((preset) => [preset.id, preset] as const))(
    'takes %s dimensions from knifeSlotDimensions',
    (_id, preset) => {
      const dims = knifeSlotDimensions(preset.knife);
      const cutout = build(preset.id);
      expect(cutout.width).toBe(dims.widthMm);
      expect(cutout.depth).toBe(dims.depthMm);
      expect(cutout.cutDepth).toBe(dims.cutDepthMm);
      expect(cutout.knife?.presetId).toBe(preset.id);
    }
  );

  it('stores no openEnd for an enclosed slot', () => {
    const cutout = build('chef8', 'enclosed');
    expect(cutout.knife).toBeDefined();
    expect(cutout.knife && 'openEnd' in cutout.knife).toBe(false);
    expect(knifeSlotWallExits(solidParams(cutout), 252, 252)).toEqual([]);
  });

  it('snaps quarter turns into [0, 360)', () => {
    expect(build('chef8', 'end', 1).rotation).toBe(90);
    expect(build('chef8', 'end', 5).rotation).toBe(90);
    expect(build('chef8', 'end', -1).rotation).toBe(270);
  });

  it('returns undefined for an unknown preset', () => {
    expect(
      knifeSlotCutout({
        id: 'k',
        presetId: 'cleaver',
        handleSide: 'end',
        x: 0,
        y: 0,
        quarterTurns: 0,
      })
    ).toBeUndefined();
  });

  describe.each(['start', 'end'] as const)('handle side %s', (handleSide) => {
    it.each([0, 1, 2, 3])('exits through the wall knifeExitSide names at %i quarter turns', (q) => {
      const cutout = build('paring', handleSide, q, 100, 100);
      const exits = knifeSlotWallExits(solidParams(cutout), 252, 252);
      expect(exits).toHaveLength(1);
      expect(exits[0].side).toBe(knifeExitSide(q * 90, handleSide));
      expect(knifeOpenEndForExit(exits[0].side, q * 90)).toBe(handleSide);
    });
  });

  it('names no handle side for a wall the slot runs along', () => {
    expect(knifeOpenEndForExit('front', 0)).toBeUndefined();
    expect(knifeOpenEndForExit('back', 180)).toBeUndefined();
    expect(knifeOpenEndForExit('left', 90)).toBeUndefined();
  });

  it('lists every handle side', () => {
    expect(KNIFE_SLOT_HANDLE_SIDES).toEqual(['start', 'end', 'enclosed']);
  });
});

describe('knifeSlotCutout matches the editor', () => {
  it('equals the default cutout the editor places', () => {
    const editor = createDefaultCutout('k1', 'knifeSlot', 20, 20, 215, 3.8);
    expect(editor).toEqual(build('chef8'));
  });

  it.each(KNIFE_SLOT_PRESETS.map((preset) => preset.id))(
    'gives the cutout applySpec gives for %s',
    (presetId) => {
      const start = build(presetId === 'chef8' ? 'paring' : 'chef8', 'end', 0, 200, 200);
      const onUpdate = vi.fn<(patch: Partial<Cutout>) => void>();
      render(
        <CutoutKnifeControls
          cutout={start}
          binWidth={500}
          binDepth={500}
          throughOnly
          disabled={false}
          onUpdate={onUpdate}
        />
      );
      const preset = KNIFE_SLOT_PRESETS.find((p) => p.id === presetId);
      fireEvent.click(screen.getByRole('button', { name: preset?.labelKey }));
      expect(onUpdate).toHaveBeenCalledTimes(1);
      const edited: Cutout = { ...start, ...onUpdate.mock.calls[0][0] };
      expect(edited).toEqual(build(presetId, 'end', 0, edited.x, edited.y));
      expect(edited.x + edited.width / 2).toBeCloseTo(start.x + start.width / 2);
      expect(edited.y + edited.depth / 2).toBeCloseTo(start.y + start.depth / 2);
    }
  );
});
