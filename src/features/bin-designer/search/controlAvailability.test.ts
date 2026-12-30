import { describe, it, expect } from 'vitest';
import {
  isDesignerControlAvailable,
  isDesignerOptionAvailable,
  WALL_CONNECTORS_TARGET,
  type ControlAvailabilityContext,
} from './controlAvailability';

const baseCtx: ControlAvailabilityContext = {
  style: 'standard',
  hasText: true,
  splitOptionsShown: true,
  slideTrayEnabled: true,
  lidEnabled: true,
  scanAvailable: true,
  toolSetAvailable: true,
};

describe('isDesignerControlAvailable', () => {
  it('treats non-conditional controls as always available', () => {
    expect(isDesignerControlAvailable('bd-dimensions', baseCtx)).toBe(true);
    expect(
      isDesignerControlAvailable('bd-dimensions', {
        style: 'solid',
        hasText: false,
        splitOptionsShown: false,
        slideTrayEnabled: false,
        lidEnabled: false,
        scanAvailable: false,
        toolSetAvailable: false,
      })
    ).toBe(true);
  });

  it('offers lid text only while the bin has a lid', () => {
    expect(isDesignerControlAvailable('bd-lid-text', baseCtx)).toBe(true);
    expect(isDesignerControlAvailable('bd-lid-text', { ...baseCtx, lidEnabled: false })).toBe(
      false
    );
  });

  it('offers Add a tool set only where its entry renders', () => {
    expect(isDesignerControlAvailable('bd-tool-set', baseCtx)).toBe(true);
    expect(isDesignerControlAvailable('bd-tool-set', { ...baseCtx, toolSetAvailable: false })).toBe(
      false
    );
  });

  it('hides label tabs unless the bin is a standard style', () => {
    expect(isDesignerControlAvailable('bd-label-tabs', { ...baseCtx, style: 'standard' })).toBe(
      true
    );
    expect(isDesignerControlAvailable('bd-label-tabs', { ...baseCtx, style: 'solid' })).toBe(false);
    expect(isDesignerControlAvailable('bd-label-tabs', { ...baseCtx, style: 'slotted' })).toBe(
      false
    );
  });

  it('hides typography until the design has text', () => {
    expect(isDesignerControlAvailable('bd-type', { ...baseCtx, hasText: true })).toBe(true);
    expect(isDesignerControlAvailable('bd-type', { ...baseCtx, hasText: false })).toBe(false);
  });

  it('hides the slide tray unless the labs flag is on', () => {
    expect(
      isDesignerControlAvailable('bd-slide-tray', { ...baseCtx, slideTrayEnabled: true })
    ).toBe(true);
    expect(
      isDesignerControlAvailable('bd-slide-tray', { ...baseCtx, slideTrayEnabled: false })
    ).toBe(false);
  });

  it('always offers print fit, which shows the bed and nozzle for every bin', () => {
    expect(
      isDesignerControlAvailable('bd-print-fit', { ...baseCtx, splitOptionsShown: false })
    ).toBe(true);
  });
});

describe('isDesignerOptionAvailable', () => {
  it('offers the bed and nozzle rows while the split controls are hidden', () => {
    const ctx = { ...baseCtx, splitOptionsShown: false };
    expect(
      isDesignerOptionAvailable({ section: 'bd-print-fit', target: 'bd-print-bed' }, ctx)
    ).toBe(true);
    expect(isDesignerOptionAvailable({ section: 'bd-print-fit', target: 'bd-nozzle' }, ctx)).toBe(
      true
    );
    expect(isDesignerOptionAvailable({ section: 'bd-print-fit' }, ctx)).toBe(false);
    expect(
      isDesignerOptionAvailable({ section: 'bd-print-fit', target: WALL_CONNECTORS_TARGET }, ctx)
    ).toBe(false);
    expect(isDesignerOptionAvailable({ section: 'bd-print-fit' }, baseCtx)).toBe(true);
  });
});
