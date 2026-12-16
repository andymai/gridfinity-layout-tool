import { describe, it, expect } from 'vitest';
import { splitConnectorsSuppressedByBase, splitHasConnectors } from './splitUtils';

const base = (over: Partial<{ lightweight: boolean; spacer: boolean; style: string }> = {}) => ({
  lightweight: false,
  spacer: false,
  style: 'standard',
  ...over,
});

describe('splitConnectorsSuppressedByBase', () => {
  it('suppresses connectors targeting the old floor plane of a Nesting body', () => {
    expect(
      splitConnectorsSuppressedByBase({
        ...base(),
        style: 'lid',
        trayBottom: { floorAtBed: true },
      })
    ).toBe(true);
    expect(splitConnectorsSuppressedByBase({ ...base(), style: 'lid' })).toBe(false);
  });
  it('suppresses on a lightweight or spacer base — no solid floor for the scarf', () => {
    expect(splitConnectorsSuppressedByBase(base({ lightweight: true }))).toBe(true);
    expect(splitConnectorsSuppressedByBase(base({ spacer: true }))).toBe(true);
  });

  it('exempts a flat base, which has a real floor', () => {
    expect(splitConnectorsSuppressedByBase(base({ lightweight: true, style: 'flat' }))).toBe(false);
    expect(splitConnectorsSuppressedByBase(base({ spacer: true, style: 'flat' }))).toBe(false);
  });

  it('allows a standard base', () => {
    expect(splitConnectorsSuppressedByBase(base())).toBe(false);
  });
});

describe('splitHasConnectors', () => {
  it('is false when the design turned connectors off', () => {
    expect(splitHasConnectors({ base: base(), splitConnectors: { enabled: false } })).toBe(false);
  });

  it('is false when the base cannot host them, whatever the design asked for', () => {
    expect(
      splitHasConnectors({ base: base({ lightweight: true }), splitConnectors: { enabled: true } })
    ).toBe(false);
  });

  it('is true when both the design and the base allow them', () => {
    expect(splitHasConnectors({ base: base(), splitConnectors: { enabled: true } })).toBe(true);
  });

  it('defaults to true when the design has no stored preference', () => {
    expect(splitHasConnectors({ base: base() })).toBe(true);
  });
});
