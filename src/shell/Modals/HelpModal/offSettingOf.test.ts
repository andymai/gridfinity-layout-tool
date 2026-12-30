import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { PLATE_CONTROL } from '@/features/baseplate/components/BaseplatePanel/plateControls';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import { showOffSettings } from '@/features/bin-designer/search/controlAvailability';
import { getStaticTranslation as t } from '@/i18n';
import type { FeatureHelpEntry } from '@/shared/help/helpEntry';
import { gridUnits, mm, type StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { offSettingOf, offSettingsOn } from './offSettingOf';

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
    expect(offSettingOf(attachment, 'designer', reader({}))).toBeNull();
    expect(offSettingOf(attachment, 'designer', reader({ 'bd-lid': 'no lip' }))?.reason).toBe(
      'no lip'
    );
    const both = reader({ 'bd-lid': 'no lip', 'opt-lid-attachment': 'off' });
    expect(offSettingOf(attachment, 'designer', both)?.reason).toBe('off');
  });

  it('asks only about settings of the open page', () => {
    const read = vi.fn(() => ({ reason: 'off' }));
    expect(offSettingOf(attachment, 'baseplate', read)).toBeNull();
    const { target: _target, ...tip } = attachment;
    expect(offSettingOf({ ...tip, kind: 'tip' }, 'designer', read)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});

describe('offSettingsOn', () => {
  const plate = (units: number, patch: Partial<StoredBaseplateParams> = {}): void => {
    const stored: StoredBaseplateParams = {
      ...DEFAULT_BASEPLATE_PARAMS,
      syncWithLayout: false,
      baseplateWidth: gridUnits(units),
      baseplateDepth: gridUnits(4),
      ...patch,
    };
    const { params, bedWidthMm, bedDepthMm } = layoutGenerationInput(createTestLayout(), stored);
    const tiling = computeBaseplateTiling(params, bedWidthMm, bedDepthMm);
    useBaseplatePageStore.getState().setTiling(tiling);
  };
  const connectors = (): string | undefined =>
    offSettingsOn('baseplate', t)(PLATE_CONTROL.connectors)?.reason;

  beforeEach(() => useBaseplatePageStore.getState().setTiling(null));
  afterEach(() => useBaseplatePageStore.getState().setTiling(null));

  it('says what the row says about connectors on a plate in one piece', () => {
    expect(connectors()).toBeUndefined();
    plate(4);
    expect(connectors()).toBe(t('baseplate.connectors.onePiece'));
    expect(offSettingsOn('baseplate', t)(PLATE_CONTROL.magnets)).toBeNull();
    plate(4, { paddingFront: mm(12), detachMargins: true });
    expect(connectors()).toContain(t('baseplate.detachMarginConnector'));
    plate(10);
    expect(connectors()).toBeUndefined();
  });

  it('reads the panel of the bin designer there, and knows nothing on another page', () => {
    const stop = showOffSettings(() => reader({ 'bd-lid': 'no lip' }));
    plate(4);
    expect(offSettingsOn('designer', t)('bd-lid')?.reason).toBe('no lip');
    expect(offSettingsOn('layout', t)(PLATE_CONTROL.connectors)).toBeNull();
    stop();
  });
});
