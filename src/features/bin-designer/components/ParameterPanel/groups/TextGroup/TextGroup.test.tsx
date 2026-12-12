import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TextGroup } from './TextGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function helpTargets(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-help-target]')).map(
    (el) => el.getAttribute('data-help-target') ?? ''
  );
}

describe('TextGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('shows floor text and hides typography until the design carries text', () => {
    const { container } = render(<TextGroup />);
    expect(container.querySelector('[data-help-target="bd-floor-text"]')).not.toBeNull();
    expect(container.textContent).toContain('binDesigner.floor.text.heading');
    expect(container.querySelector('[data-help-target="bd-type"]')).toBeNull();
  });

  it('shows walls first, then floor text, then typography, once the design carries text', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
      },
    });
    const { container } = render(<TextGroup />);
    const targets = helpTargets(container);
    const walls = targets.indexOf('bd-wall-text');
    const floorText = targets.indexOf('bd-floor-text');
    const type = targets.indexOf('bd-type');
    expect(walls).toBe(0);
    expect(floorText).toBeGreaterThan(walls);
    expect(type).toBeGreaterThan(floorText);
  });

  it('shows walls, lid, floor text and typography in that order when the lid is on', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
        surfaceText: { lidText: 'Fuses' },
      },
    });
    const { container } = render(<TextGroup />);
    expect(helpTargets(container)).toEqual([
      'bd-wall-text',
      'bd-lid-text',
      'bd-floor-text',
      'bd-type',
    ]);
  });

  it('hides the lid block while the bin has no lid', () => {
    const { container, queryByRole } = render(<TextGroup />);
    expect(container.querySelector('[data-help-target="bd-lid-text"]')).toBeNull();
    expect(queryByRole('switch', { name: 'binDesigner.lid.section.text' })).toBeNull();
  });

  it('places the links after floor text and before typography', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      },
    });
    const { container } = render(<TextGroup />);
    const floorText = container.querySelector('[data-help-target="bd-floor-text"]');
    const type = container.querySelector('[data-help-target="bd-type"]');
    const link = screen.getByRole('button', { name: /binDesigner\.textGroup\.linkAria/ });
    expect(floorText?.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(type?.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  it('shows the wall text toggle, which opens the four wall boxes', () => {
    const { getByRole, getAllByRole } = render(<TextGroup />);
    fireEvent.click(getByRole('switch', { name: 'binDesigner.walls.text.heading' }));
    expect(getAllByRole('textbox', { name: 'binDesigner.walls.text.sideAria' })).toHaveLength(4);
  });

  it('shows typography when a linked bin captions the blank label tab', () => {
    useDesignerStore.setState({
      currentDesignId: 'design-1',
      params: { ...DEFAULT_BIN_PARAMS, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } },
    });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ linkedDesignId: designId('design-1'), label: 'Bolts' })],
      }),
    });
    const { container } = render(<TextGroup />);
    expect(container.querySelector('[data-help-target="bd-type"]')).not.toBeNull();
  });
});
