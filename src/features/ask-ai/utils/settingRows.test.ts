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
    expect(groups[3].rows[0]).toMatchObject({ label: 'mysteryKey' });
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
      ['interior', ['compartments']],
      ['features', ['lid › enabled']],
    ]);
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
    expect(rows).toEqual(['Höhe', 'Beschriftungslaschen › enabled']);
  });
});
