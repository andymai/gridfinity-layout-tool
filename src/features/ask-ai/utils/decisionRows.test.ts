import { beforeEach, describe, expect, it } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import en from '@/i18n/locales/en';
import { resetAllStores } from '@/test/testUtils';
import { decisionRows } from './decisionRows';

const t = (key: string): string => en[key] ?? key;

const designCall = (data: Record<string, unknown>): PreparedCall => ({
  id: 'd',
  kind: 'change',
  title: 'Taller',
  preview: null,
  data: {
    tool: 'design',
    input: {},
    target: 'open',
    designId: 'x',
    name: null,
    changes: [{ path: 'height', from: 3, to: 6 }],
    plan: null,
    ...data,
  },
  unavailable: false,
});

beforeEach(() => {
  resetAllStores();
});

describe('decisionRows', () => {
  it('keeps the rows of a change to the open design, for the designer', () => {
    const rows = decisionRows(designCall({ session: 4 }), t);
    expect(rows).toMatchObject({ tool: 'designer', design: { designId: 'x', session: 4 } });
    expect(rows?.groups.flatMap((group) => group.rows.map((row) => row.label))).toEqual(['Height']);
  });

  it('keeps no rows for a new design, a copy or a pocket change, whose controls are not on screen', () => {
    expect(decisionRows(designCall({ target: 'new' }), t)).toBeUndefined();
    expect(decisionRows(designCall({ target: 'copy' }), t)).toBeUndefined();
    expect(decisionRows(designCall({ pockets: true }), t)).toBeUndefined();
  });

  it('keeps the rows of a baseplate change, for the baseplate tool', () => {
    const rows = decisionRows(
      {
        id: 'b',
        kind: 'change',
        title: 'Add magnets',
        preview: null,
        data: {
          tool: 'baseplate',
          input: {},
          layoutId: 'desk',
          changes: [{ path: 'magnetHoles', from: false, to: true }],
          params: {},
        },
        unavailable: false,
      },
      t
    );
    expect(rows).toMatchObject({ tool: 'baseplate', layoutId: 'desk' });
    expect(rows?.groups[0]?.rows[0]?.label).toBe('Magnet holes');
  });
});
