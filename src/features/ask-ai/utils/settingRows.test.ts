import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { baseplateRows, designRows } from './settingRows';

const t = (key: string): string => en[key] ?? key;

describe('baseplateRows', () => {
  it('groups the changed settings by kind, with the panel labels and plain values', () => {
    const groups = baseplateRows(
      [
        { path: 'magnetHoles', from: false, to: true },
        { path: 'paddingLeft', from: 0, to: 5 },
        { path: 'screwHoles.diameter', from: undefined, to: 4 },
        { path: 'mysteryKey', from: 'a', to: 'b' },
      ],
      t
    );
    expect(groups.map((group) => group.group)).toEqual(['padding', 'magnets', 'screws', 'plate']);
    expect(groups[0].rows[0]).toEqual({
      path: 'paddingLeft',
      label: 'Left',
      from: '0',
      to: '5',
    });
    expect(groups[1].rows[0]).toMatchObject({ label: 'Magnet holes', from: 'Off', to: 'On' });
    expect(groups[2].rows[0]).toMatchObject({ from: 'Default', to: '4' });
    expect(groups[3].rows[0]).toMatchObject({ label: 'Mystery key' });
  });

  it('names a setting that the panel does not label in plain words, with no raw key', () => {
    const labels = baseplateRows(
      [
        { path: 'screwHoles.enabled', from: false, to: true },
        { path: 'screwHoles.headStyle', from: 'flat', to: 'countersink' },
        { path: 'splitOverride', from: undefined, to: { cols: 2, rows: 1 } },
        { path: 'cornerRadii.0', from: 0, to: 4 },
      ],
      t
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(labels).toEqual([
      'Screw holes',
      'Screw holes › head style',
      'Split override',
      'Corner radii › 0',
    ]);
  });
});

describe('designRows', () => {
  it("groups a design's settings by the designer page that holds them, in the rail order", () => {
    const groups = designRows(
      [
        { path: 'lid.enabled', from: false, to: true },
        { path: 'wallThickness', from: 1.2, to: 1.6 },
        { path: 'compartments', from: null, to: { columns: 2 } },
      ],
      t
    );
    expect(groups.map((group) => [group.group, group.rows.map((row) => row.label)])).toEqual([
      ['shape', ['Wall thickness']],
      ['interior', ['Compartments']],
      ['features', ['Lid']],
    ]);
  });

  it('leaves the enabled leaf to the Off and On values, at any depth', () => {
    const labels = designRows(
      [
        { path: 'base.solid', from: false, to: true },
        { path: 'handles.front.enabled', from: false, to: true },
        { path: 'wallPattern.enabled', from: false, to: true },
        { path: 'scoop.enabled', from: false, to: true },
      ],
      t
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(labels).toEqual(['Base › solid', 'Finger scoop', 'Handles › front', 'Wall pattern']);
  });
});

describe('designRows labels', () => {
  it("uses the designer panel's labels in the reader's language", () => {
    const de = (key: string): string =>
      ({ 'binDesigner.labelTabs': 'Beschriftungslaschen', 'common.height': 'Höhe' })[key] ?? key;
    const rows = designRows(
      [
        { path: 'height', from: 3, to: 6 },
        { path: 'label.enabled', from: false, to: true },
      ],
      de
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(rows).toEqual(['Höhe', 'Beschriftungslaschen']);
  });
});
