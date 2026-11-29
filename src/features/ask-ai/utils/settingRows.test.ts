import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { baseplateRows } from './settingRows';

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
