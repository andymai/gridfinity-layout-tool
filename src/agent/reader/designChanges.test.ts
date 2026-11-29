import { describe, expect, it } from 'vitest';
import { prepareDesignChanges } from './designChanges';
import type { DesignRules } from './designChanges';

const DEFAULTS = { width: 1, depth: 1, height: 3, label: { enabled: false, width: 100 } };

// A designer that fills missing settings, caps the height at 20 and refuses a width over 8.
const rules: DesignRules = {
  migrate: (params) => ({
    ...DEFAULTS,
    ...params,
    height: Math.min(Number(params.height ?? DEFAULTS.height), 20),
  }),
  check: (params) =>
    Number(params.width) > 8 ? { path: 'width', reason: 'Width goes up to 8 units.' } : null,
  defaults: () => DEFAULTS,
};

const open = { width: 2, depth: 1, height: 6, label: { enabled: false, width: 100 } };
const run = (set: { path: string; value: unknown }[], target: 'open' | 'new' = 'open') =>
  prepareDesignChanges(
    open,
    { summary: 'Change it', target, ...(target === 'new' ? { name: 'Tray' } : {}), set },
    rules
  );

describe('prepareDesignChanges', () => {
  it('sets each path on the open design, and lists what moves', () => {
    const prepared = run([
      { path: 'height', value: 9 },
      { path: 'label.enabled', value: true },
    ]);
    expect(prepared).toMatchObject({
      kind: 'preview',
      target: 'open',
      params: { height: 9, label: { enabled: true, width: 100 } },
      changes: [
        { path: 'height', from: 6, to: 9 },
        { path: 'label.enabled', from: false, to: true },
      ],
    });
  });

  it('refuses the cutouts, which their own editor owns, and keys that a design does not have', () => {
    expect(run([{ path: 'cutouts', value: [] }])).toMatchObject({
      kind: 'refused',
      data: { path: 'cutouts' },
    });
    expect(run([{ path: 'drawer', value: 1 }])).toMatchObject({
      kind: 'refused',
      data: { reason: 'drawer is not a bin design setting.' },
    });
  });

  it('refuses a value that the designer would change or refuse', () => {
    expect(run([{ path: 'height', value: 30 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'height' },
    });
    expect(run([{ path: 'width', value: 12 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'width', reason: 'Width goes up to 8 units.' },
    });
  });

  it('makes a new design from the defaults, with its name', () => {
    expect(run([{ path: 'width', value: 3 }], 'new')).toMatchObject({
      kind: 'preview',
      target: 'new',
      name: 'Tray',
      params: { width: 3, depth: 1, height: 3 },
    });
    expect(
      prepareDesignChanges(
        open,
        { summary: 'New', target: 'new', set: [{ path: 'width', value: 3 }] },
        rules
      )
    ).toMatchObject({ kind: 'refused', data: { reason: 'A new design needs a name.' } });
  });

  it('needs an open design to change one', () => {
    expect(
      prepareDesignChanges(
        null,
        { summary: 'Taller', target: 'open', set: [{ path: 'height', value: 9 }] },
        rules
      )
    ).toMatchObject({ kind: 'refused' });
  });
});
