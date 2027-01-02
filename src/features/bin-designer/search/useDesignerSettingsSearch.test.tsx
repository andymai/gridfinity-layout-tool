import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDesignerSettingsSearch } from './useDesignerSettingsSearch';
import { DESIGNER_CONTROL_SEARCH } from './designerControlRegistry';
import type { ControlAvailabilityContext } from './controlAvailability';

const allAvailable: ControlAvailabilityContext = {
  style: 'standard',
  hasText: true,
  splitOptionsShown: true,
  slideTrayEnabled: true,
  lidEnabled: true,
  scanAvailable: true,
  toolSetAvailable: true,
};

const restricted: ControlAvailabilityContext = {
  style: 'solid',
  hasText: false,
  splitOptionsShown: false,
  slideTrayEnabled: false,
  lidEnabled: false,
  scanAvailable: false,
  toolSetAvailable: false,
};

const ids = (results: { controlId: string }[]) => results.map((r) => r.controlId);
const labels = (results: { label: string }[]) => results.map((r) => r.label);

describe('useDesignerSettingsSearch', () => {
  it('offers Scan a tool only where its button renders', () => {
    const offers = (ctx: typeof allAvailable): boolean =>
      renderHook(() => useDesignerSettingsSearch('scan', ctx)).result.current.some(
        (r) => r.id === 'opt-scan-tool' && r.target === 'bd-scan-tool'
      );
    expect(offers(allAvailable)).toBe(true);
    expect(offers({ ...allAvailable, scanAvailable: false })).toBe(false);
  });

  it.each(['socket', 'ratchet'])('finds Add a tool set for %s', (query) => {
    const { result } = renderHook(() => useDesignerSettingsSearch(query, allAvailable));
    expect(result.current.map((r) => r.id)).toContain('opt-tool-set');
  });

  it('offers Exact sizes only where the interior has fixed dividers', () => {
    const offers = (style: (typeof allAvailable)['style']): boolean =>
      renderHook(() =>
        useDesignerSettingsSearch('exact sizes', { ...allAvailable, style })
      ).result.current.some((r) => r.id === 'opt-exact-sizes');
    expect(offers('standard')).toBe(true);
    expect(offers('solid')).toBe(false);
  });

  it('keeps the print-fit notice searchable but drops split options it does not render', () => {
    const notesOnly = { ...allAvailable, splitOptionsShown: false };
    const results = renderHook(() => useDesignerSettingsSearch('split', notesOnly)).result.current;
    expect(results.some((r) => r.kind === 'option' && r.controlId === 'bd-print-fit')).toBe(false);
    const nozzle = renderHook(() => useDesignerSettingsSearch('nozzle', notesOnly)).result.current;
    expect(nozzle.find((r) => r.id === 'opt-nozzle')).toMatchObject({
      controlId: 'bd-print-fit',
      target: 'bd-nozzle',
    });
    const section = renderHook(() => useDesignerSettingsSearch('', notesOnly)).result.current;
    expect(ids(section)).toContain('bd-print-fit');

    const withOptions = renderHook(() => useDesignerSettingsSearch('split', allAvailable)).result
      .current;
    expect(withOptions.some((r) => r.id === 'opt-split-to-fit-bed')).toBe(true);
  });

  it('browses only the sections, ordered by category, when the query is empty', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('', allAvailable));
    expect(result.current).toHaveLength(DESIGNER_CONTROL_SEARCH.length);
    expect(result.current.every((r) => r.kind === 'section')).toBe(true);
    expect(result.current[0].category).toBe('shape');
    const order = ['shape', 'top', 'interior', 'base', 'text', 'appearance'];
    const seen = result.current.map((r) => order.indexOf(r.category));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it('files the stacking lip under Top rim, in Top', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('stacking lip', allAvailable));
    const hit = result.current.find((r) => r.label === 'Stacking lip');
    expect(hit?.controlId).toBe('bd-top-rim');
    expect(hit?.category).toBe('top');
    expect(hit?.breadcrumb).toBe('Top rim');
  });

  it('surfaces a finer sub-option, with its section as a breadcrumb', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('lightweight', allAvailable));
    const hit = result.current.find((r) => r.label === 'Lightweight floor');
    expect(hit).toBeDefined();
    expect(hit?.kind).toBe('option');
    expect(hit?.controlId).toBe('bd-base');
    expect(hit?.breadcrumb).toBeTruthy();
  });

  it('highlights the matched span of the label', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('floor', allAvailable));
    const hit = result.current.find((r) => r.label === 'Lightweight floor');
    // "Lightweight floor" — the run "floor" starts at index 12.
    expect(hit?.highlight).toEqual([[12, 17]]);
  });

  it('finds Taper walls first for a draft angle', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('draft angle', allAvailable));
    expect(result.current[0]?.label).toBe('Taper walls');
    expect(result.current[0]?.controlId).toBe('bd-overhang');
  });

  it('matches a section by a synonym that is not in its label', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('drainage', allAvailable));
    expect(ids(result.current)).toContain('bd-floor-pattern');
  });

  it('names the group that opens for a result, the same group in both views', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('drainage', allAvailable));
    const hit = result.current.find((r) => r.controlId === 'bd-floor-pattern');
    expect(hit?.category).toBe('base');
    expect(hit?.categoryLabel).toBe('Base');
  });

  it('finds Label slots in Interior and Drainage holes in Base', () => {
    const slots = renderHook(() => useDesignerSettingsSearch('label slots', allAvailable));
    const slotHit = slots.result.current.find((r) => r.label === 'Label slots');
    expect(slotHit?.controlId).toBe('bd-label-slots');
    expect(slotHit?.category).toBe('interior');

    const drainage = renderHook(() => useDesignerSettingsSearch('drainage holes', allAvailable));
    const drainHit = drainage.result.current.find((r) => r.label === 'Drainage holes');
    expect(drainHit?.controlId).toBe('bd-floor-pattern');
    expect(drainHit?.category).toBe('base');
  });

  it('files Floor text in Text under its own section', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('floor text', allAvailable));
    const hit = result.current.find((r) => r.label === 'Floor text');
    expect(hit?.controlId).toBe('bd-floor-text');
    expect(hit?.category).toBe('text');
  });

  it('opens Text for wall text, at its own section', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('wall text', allAvailable));
    const top = result.current[0];
    expect(top.label).toBe('Wall text');
    expect(top.controlId).toBe('bd-wall-text');
    expect(top.category).toBe('text');
    expect(result.current.filter((r) => r.label === 'Wall text')).toHaveLength(1);
  });

  it('opens Text for lid text, at its own section', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('lid text', allAvailable));
    const top = result.current[0];
    expect(top.label).toBe('Lid text');
    expect(top.controlId).toBe('bd-lid-text');
    expect(top.category).toBe('text');
  });

  it('ranks an exact-label hit first', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('lid', allAvailable));
    expect(result.current[0].controlId).toBe('bd-lid');
  });

  it('omits records whose section is not currently mounted', () => {
    const label = renderHook(() => useDesignerSettingsSearch('label', restricted));
    expect(ids(label.result.current)).not.toContain('bd-label-tabs');

    const font = renderHook(() => useDesignerSettingsSearch('font', restricted));
    expect(ids(font.result.current)).not.toContain('bd-type');

    const split = renderHook(() => useDesignerSettingsSearch('split', restricted));
    expect(split.result.current.some((r) => r.id === 'opt-split-to-fit-bed')).toBe(false);
  });

  it('never jumps to the unanchored lid-grip marker (grip lands on the lid)', () => {
    const { result } = renderHook(() => useDesignerSettingsSearch('scallop', allAvailable));
    expect(ids(result.current)).not.toContain('bd-lid-grip');
    expect(labels(result.current)).toContain('Lid grip');
    expect(result.current.find((r) => r.label === 'Lid grip')?.controlId).toBe('bd-lid');
  });
});
