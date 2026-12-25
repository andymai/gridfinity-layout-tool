import { describe, it, expect, vi } from 'vitest';
import {
  DESIGNER_HELP_SURFACES,
  groupForControl,
  jumpToDesignerControl,
} from '@/features/bin-designer/settingsManifest';

describe('groupForControl', () => {
  it('files the top rim in Top', () => {
    expect(groupForControl('bd-top-rim')).toBe('top');
    expect(groupForControl('bd-lid')).toBe('top');
  });

  it('files floor text and typography in Text', () => {
    expect(groupForControl('bd-floor-text')).toBe('text');
    expect(groupForControl('bd-type')).toBe('text');
  });

  it('files wall text in Text, apart from the wall pattern', () => {
    expect(groupForControl('bd-wall-text')).toBe('text');
    expect(groupForControl('bd-wall-style')).toBe('appearance');
  });

  it('files the wall pattern and color in Appearance', () => {
    expect(groupForControl('bd-wall-style')).toBe('appearance');
    expect(groupForControl('bd-colors')).toBe('appearance');
  });

  it('files lid text in Text, apart from the lid', () => {
    expect(groupForControl('bd-lid-text')).toBe('text');
    expect(groupForControl('bd-lid')).toBe('top');
  });

  it('listens on the text help surface', () => {
    expect(DESIGNER_HELP_SURFACES).toContain('binDesigner:text');
  });

  it('listens on the appearance surface and the old finishing surface', () => {
    expect(DESIGNER_HELP_SURFACES).toContain('binDesigner:appearance');
    expect(DESIGNER_HELP_SURFACES).toContain('binDesigner:finishing');
  });

  it('files the handles and the pull tab in Shape', () => {
    expect(groupForControl('bd-handles')).toBe('shape');
    expect(groupForControl('bd-pull-tab')).toBe('shape');
  });
});

describe('jumpToDesignerControl', () => {
  const lit = () =>
    [...document.querySelectorAll<HTMLElement>('.help-target-pulse')].map(({ id }) => id);

  it('points at the control inside the section, and not at the section too', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    document.body.innerHTML = `
      <div id="section" data-help-target="bd-interior">
        <div id="grid" data-help-target="bd-compartments"></div>
      </div>`;
    jumpToDesignerControl('bd-interior', 'bd-compartments');
    await vi.waitFor(() => expect(lit()).toEqual(['grid']));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('points at the section where the panel has no such control', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    document.body.innerHTML = '<div id="section" data-help-target="bd-interior"></div>';
    jumpToDesignerControl('bd-interior', 'bd-compartments');
    await vi.waitFor(() => expect(lit()).toEqual(['section']));
  });
});
