import { describe, expect, it, vi } from 'vitest';
import type { FeatureHelpEntry } from '@/shared/help/helpEntry';
import { offSettingOf } from './offSettingOf';

const attachment: FeatureHelpEntry = {
  id: 'opt-lid-attachment',
  kind: 'feature',
  titleKey: 'Attachment',
  descriptionKey: 'Attachment',
  routes: ['designer'],
  target: { surface: 'binDesigner', controlId: 'bd-lid' },
};
const reader =
  (offs: Record<string, string>) =>
  (id: string): { reason: string } | null =>
    offs[id] === undefined ? null : { reason: offs[id] };

describe('offSettingOf', () => {
  it('prefers the reason of the setting to that of its section', () => {
    expect(offSettingOf(attachment, reader({}))).toBeNull();
    expect(offSettingOf(attachment, reader({ 'bd-lid': 'no lip' }))?.reason).toBe('no lip');
    expect(
      offSettingOf(attachment, reader({ 'bd-lid': 'no lip', 'opt-lid-attachment': 'off' }))?.reason
    ).toBe('off');
  });

  it('asks only about settings of the bin designer', () => {
    const read = vi.fn(() => ({ reason: 'off' }));
    expect(offSettingOf({ ...attachment, routes: ['baseplate'] }, read)).toBeNull();
    const { target: _target, ...tip } = attachment;
    expect(offSettingOf({ ...tip, kind: 'tip' }, read)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
