import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { Cutout } from '@/features/bin-designer/types';
import { MAX_RAISED_SHAPES } from '@/features/bin-designer/types';

function peg(id: string, over: Partial<Cutout> = {}): Cutout {
  return {
    id,
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 20,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  };
}

const store = () => useDesignerStore.getState();

describe('cutout actions on the raised board', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    store().setCutoutEditorOpen(true, 'raised');
  });

  it('writes to the raised list and leaves the pockets and the lid alone', () => {
    expect(store().addCutout(peg('a'))).toBe(true);
    const { params } = store();
    expect(params.raisedShapes?.map((c) => c.id)).toEqual(['a']);
    expect(params.cutouts).toHaveLength(0);
    expect(params.lid.cutouts).toBeUndefined();
  });

  it('edits, duplicates and removes through the same actions as pockets', () => {
    store().addCutout(peg('a'));
    store().updateCutout('a', { cutDepth: 30 });
    store().duplicateCutouts(['a']);
    expect(store().params.raisedShapes?.map((c) => c.cutDepth)).toEqual([30, 30]);
    for (const { id } of store().params.raisedShapes ?? []) store().removeCutout(id);
    expect(store().params).not.toHaveProperty('raisedShapes', expect.anything());
  });

  it('drops pocket-only roles on the way in, so a corner radius edit holds', () => {
    const cradle = peg('r', {
      shape: 'rectangle',
      width: 20,
      depth: 10,
      cradle: true,
      finger: { bottom: 'curved' },
    });
    expect(store().addLibraryCutouts([cradle], {}, {})).toBe('added');
    store().updateCutout('r', { cornerRadius: 3 });
    const [stored] = store().params.raisedShapes ?? [];
    expect(stored).not.toHaveProperty('cradle');
    expect(stored).not.toHaveProperty('finger');
    expect(stored?.cornerRadius).toBe(3);
  });

  it('drops the label, split and open sides that the build ignores, so the board does not draw them', () => {
    const tagged = peg('r', {
      shape: 'rectangle',
      width: 20,
      depth: 10,
      label: 'M3',
      split: { a: { x: 0, y: 5 }, b: { x: 20, y: 5 }, cutDepth: 2 },
      openSides: [{ side: 'front' }],
      depthMode: 'floor',
      floorMm: 2,
    });
    expect(store().addLibraryCutouts([tagged], {}, {})).toBe('added');
    const [stored] = store().params.raisedShapes ?? [];
    expect(stored?.label).toBe('');
    for (const key of ['split', 'openSides', 'depthMode', 'floorMm']) {
      expect(stored).not.toHaveProperty(key);
    }
  });

  it('refuses a shape that cannot stand', () => {
    expect(store().addCutout(peg('t', { shape: 'text' }))).toBe(false);
    expect(store().addCutout(peg('m', { shape: 'mesh' }))).toBe(false);
    expect(store().params.raisedShapes).toBeUndefined();
  });

  it('refuses a library item with a shape that cannot stand', () => {
    const outcome = store().addLibraryCutouts([peg('a'), peg('t', { shape: 'text' })], {}, {});
    expect(outcome).toBe('notRaisable');
    expect(store().params.raisedShapes).toBeUndefined();
  });

  it('adds no finger cut', () => {
    store().addCutout(peg('a'));
    expect(store().addFingerAccess('a', peg('f'))).toBe(false);
    expect(store().params.raisedShapes).toHaveLength(1);
  });

  it('stops at the cap', () => {
    for (let i = 0; i < MAX_RAISED_SHAPES; i++) store().addCutout(peg(`p${i}`));
    expect(store().addCutout(peg('over'))).toBe(false);
    expect(store().params.raisedShapes).toHaveLength(MAX_RAISED_SHAPES);
  });

  it('undoes an add', () => {
    store().addCutout(peg('a'));
    store().undo();
    expect(store().params.raisedShapes).toBeUndefined();
  });

  it('sends the pocket actions back to the bin when the editor closes', () => {
    store().setCutoutEditorOpen(false);
    expect(store().ui.cutoutTarget).toBe('bin');
    store().addCutout(peg('a', { shape: 'rectangle' }));
    expect(store().params.cutouts.map((c) => c.id)).toEqual(['a']);
    expect(store().params.raisedShapes).toBeUndefined();
  });
});
