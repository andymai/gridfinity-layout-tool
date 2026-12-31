import { describe, it, expect } from 'vitest';
import { designerPanelGroupOf } from './designerPanelGroup';

describe('designerPanelGroupOf', () => {
  it('files each setting under the group that edits it', () => {
    expect(designerPanelGroupOf('lid.enabled')).toBe('top');
    expect(designerPanelGroupOf('compartments')).toBe('interior');
    expect(designerPanelGroupOf('raisedShapes')).toBe('interior');
    expect(designerPanelGroupOf('floorPattern.type')).toBe('base');
    expect(designerPanelGroupOf('surfaceText.walls.front')).toBe('text');
    expect(designerPanelGroupOf('featureColors.enabled')).toBe('appearance');
    expect(designerPanelGroupOf('wallTexture.pattern')).toBe('appearance');
    expect(designerPanelGroupOf('gridUnitMm')).toBe('shape');
  });

  it('sends the rim fields of base to Top and the rest to Base', () => {
    expect(designerPanelGroupOf('base.stackingLip')).toBe('top');
    expect(designerPanelGroupOf('base.lipTip')).toBe('top');
    expect(designerPanelGroupOf('base.magnetHoles')).toBe('base');
    expect(designerPanelGroupOf('base')).toBe('base');
  });

  it('falls back to Shape for a setting it does not list', () => {
    expect(designerPanelGroupOf('wallThickness')).toBe('shape');
    expect(designerPanelGroupOf('somethingNew.enabled')).toBe('shape');
  });
});
