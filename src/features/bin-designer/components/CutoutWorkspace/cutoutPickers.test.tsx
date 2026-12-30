/**
 * A click on the option that is already on costs an undo step, the redo stack
 * and a full build when it reaches the store. These tests mount the pickers of
 * the cutout inspector on the real store and count what a click writes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_KNIFE_SPEC } from '@/features/bin-designer/types';
import type { Cutout } from '@/features/bin-designer/types';
import { CutoutEngraveLabelControls } from './CutoutEngraveLabelControls';
import { CutoutKnifeControls } from './CutoutKnifeControls';
import { CutoutOpenSidesControls } from './CutoutOpenSidesControls';

// Keeps the interpolated values: the plate widths differ in nothing else.
vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, string | number>): string =>
      vars ? `${key} ${Object.values(vars).join(' ')}` : key,
}));

const BOARD = { binWidth: 165, binDepth: 81 };

const LABEL_TYPE = 'binDesigner.cutoutLabelMode';
const ANCHOR = 'binDesigner.cutoutTextAnchor';
const OPEN_END = 'binDesigner.cutouts.knifeOpenEnd';
const OPENING = 'binDesigner.cutouts.openSideForm';
const ORIENTATION = 'binDesigner.cutoutSocket.orientation';
const WIDTH = 'binDesigner.cutoutSocket.width';

const pocket = (over: Partial<Cutout> = {}): Cutout => ({
  id: 'c1',
  shape: 'rectangle',
  x: 60,
  y: 20,
  width: 40,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: 'M4',
  groupId: null,
  engraveLabel: true,
  ...over,
});

const socket = (over: Partial<Cutout> = {}): Cutout => pocket({ labelMode: 'socket', ...over });

const knife = (openEnd?: 'start' | 'end'): Cutout => {
  const { openEnd: _default, ...enclosed } = DEFAULT_KNIFE_SPEC;
  return pocket({ shape: 'knifeSlot', knife: openEnd ? { ...enclosed, openEnd } : enclosed });
};

function Pickers() {
  const cutout = useDesignerStore((s) => s.params.cutouts[0]);
  const updateCutout = useDesignerStore((s) => s.updateCutout);
  const props = {
    cutout,
    disabled: false,
    onUpdate: (patch: Partial<Cutout>) => updateCutout(cutout.id, patch),
  };
  return (
    <>
      <CutoutEngraveLabelControls {...props} {...BOARD} />
      <CutoutOpenSidesControls {...props} />
      {cutout.shape === 'knifeSlot' && <CutoutKnifeControls {...props} {...BOARD} />}
    </>
  );
}

function mount(cutout: Cutout): void {
  useDesignerStore.setState((s) => ({
    params: { ...s.params, cutouts: [cutout] },
    history: { past: [], future: [] },
  }));
  // An edit and its undo, so that a stray write would clear the redo.
  useDesignerStore.getState().updateCutout(cutout.id, { name: 'Renamed' });
  useDesignerStore.getState().undo();
  render(<Pickers />);
}

function click(group: string, option: string): void {
  const buttons = within(screen.getByLabelText(group));
  fireEvent.click(
    group === ANCHOR
      ? buttons.getByLabelText(option)
      : buttons.getByText(option, { selector: 'button' })
  );
}

const stored = (): Cutout => useDesignerStore.getState().params.cutouts[0];

beforeEach(() => {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 4,
      depth: 2,
      height: 6,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    },
  });
});

describe('a click on the option that is already on', () => {
  it.each<[group: string, option: string, state: string, cutout: Cutout]>([
    [LABEL_TYPE, `${LABEL_TYPE}.engrave`, 'no stored mode', pocket()],
    [LABEL_TYPE, `${LABEL_TYPE}.engrave`, 'stored', pocket({ labelMode: 'engrave' })],
    [LABEL_TYPE, `${LABEL_TYPE}.socket`, 'stored', socket()],
    [ANCHOR, `${ANCHOR}.top`, 'no stored anchor', pocket()],
    [ANCHOR, `${ANCHOR}.left`, 'stored', pocket({ textAnchor: 'left' })],
    [ANCHOR, `${ANCHOR}.bottom`, 'stored as an old side', pocket({ textSide: 'bottom' })],
    [OPEN_END, `${OPEN_END}.enclosed`, 'no stored end', knife()],
    [OPEN_END, `${OPEN_END}.start`, 'stored', knife('start')],
    [OPENING, `${OPENING}.open`, 'open side', pocket({ openSides: [{ side: 'right' }] })],
    [
      OPENING,
      `${OPENING}.tunnel`,
      'tunnel',
      pocket({ openSides: [{ side: 'right', tunnel: true }] }),
    ],
    [ORIENTATION, 'binDesigner.cutoutSocket.horizontal', 'no stored angle', socket()],
    [ORIENTATION, 'binDesigner.cutoutSocket.horizontal', 'stored', socket({ textAngle: 0 })],
    [ORIENTATION, 'binDesigner.cutoutSocket.vertical', 'stored', socket({ textAngle: 90 })],
    [WIDTH, 'binDesigner.cutoutSocket.widthAuto 3', 'no stored width', socket()],
    [WIDTH, 'binDesigner.cutoutSocket.widthU 1', 'stored', socket({ labelPlateWidthU: 1 })],
  ])('writes nothing: %s, %s (%s)', (group, option, _state, cutout) => {
    mount(cutout);
    const before = useDesignerStore.getState();
    expect(before.history.future).toHaveLength(1);

    click(group, option);

    const after = useDesignerStore.getState();
    expect(after.history).toEqual(before.history);
    expect(after.generation.epoch).toBe(before.generation.epoch);
    expect(after.params).toBe(before.params);
  });
});

describe('a click that changes the stored value', () => {
  it.each<[group: string, option: string, cutout: Cutout, change: Partial<Cutout>]>([
    [LABEL_TYPE, `${LABEL_TYPE}.socket`, pocket(), { labelMode: 'socket', engraveLabel: true }],
    [LABEL_TYPE, `${LABEL_TYPE}.engrave`, socket(), { labelMode: 'engrave' }],
    [ANCHOR, `${ANCHOR}.left`, pocket(), { textAnchor: 'left' }],
    [OPEN_END, `${OPEN_END}.enclosed`, knife('end'), { knife: knife().knife }],
    [OPEN_END, `${OPEN_END}.end`, knife(), { knife: knife('end').knife }],
    [
      OPENING,
      `${OPENING}.tunnel`,
      pocket({ openSides: [{ side: 'right' }] }),
      { openSides: [{ side: 'right', tunnel: true }] },
    ],
    [
      OPENING,
      `${OPENING}.open`,
      pocket({ openSides: [{ side: 'right', tunnel: true }] }),
      { openSides: [{ side: 'right' }] },
    ],
    [ORIENTATION, 'binDesigner.cutoutSocket.vertical', socket(), { textAngle: 90 }],
    [
      ORIENTATION,
      'binDesigner.cutoutSocket.horizontal',
      socket({ textAngle: 90 }),
      { textAngle: 0 },
    ],
    [WIDTH, 'binDesigner.cutoutSocket.widthU 2', socket(), { labelPlateWidthU: 2 }],
    [
      WIDTH,
      'binDesigner.cutoutSocket.widthAuto 1',
      socket({ labelPlateWidthU: 1 }),
      { labelPlateWidthU: undefined },
    ],
    // The option already shows as on, but the stored value is another one.
    [
      ORIENTATION,
      'binDesigner.cutoutSocket.horizontal',
      socket({ textAngle: 30 }),
      { textAngle: 0 },
    ],
    [
      ORIENTATION,
      'binDesigner.cutoutSocket.vertical',
      socket({ textAngle: 100 }),
      { textAngle: 90 },
    ],
    [
      WIDTH,
      'binDesigner.cutoutSocket.widthAuto 1',
      // The bin has room for a 1U plate only, so the stored 3U cannot show.
      socket({ labelPlateWidthU: 3, textAnchor: 'left' }),
      { labelPlateWidthU: undefined },
    ],
  ])('writes once: %s, %s (%#)', (group, option, cutout, change) => {
    mount(cutout);
    const before = useDesignerStore.getState();

    click(group, option);

    const after = useDesignerStore.getState();
    expect(after.history.past).toHaveLength(before.history.past.length + 1);
    expect(after.generation.epoch).toBe(before.generation.epoch + 1);
    expect(stored()).toEqual({ ...cutout, ...change });
  });
});
