import { describe, it, expect } from 'vitest';
import { groupForControl } from './settingsManifest';

describe('groupForControl', () => {
  it('files the top rim in Top', () => {
    expect(groupForControl('bd-top-rim')).toBe('top');
    expect(groupForControl('bd-lid')).toBe('top');
  });

  it('files the handles and the pull tab in Shape', () => {
    expect(groupForControl('bd-handles')).toBe('shape');
    expect(groupForControl('bd-pull-tab')).toBe('shape');
  });
});
