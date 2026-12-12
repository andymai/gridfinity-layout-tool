import { describe, it, expect } from 'vitest';
import { DESIGNER_HELP_SURFACES, groupForControl } from './settingsManifest';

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
