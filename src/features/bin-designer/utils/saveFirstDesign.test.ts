// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { getStaticTranslation } from '@/i18n';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { listDesigns } from '../storage/DesignerStorage';
import { useDesignerStore } from '../store/designer';
import { saveFirstDesign } from './saveFirstDesign';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState({
    itemKind: 'bin',
    currentDesignId: null,
    params: DEFAULT_BIN_PARAMS,
  });
});

it('stores an edit made while the first save runs, in the same design', async () => {
  const before = expectOk(await listDesigns()).length;
  const saving = saveFirstDesign('New bin', getStaticTranslation);
  useDesignerStore.getState().setParam('wallThickness', 1.6);
  const saved = expectOk(await saving);
  expect(saved.params?.wallThickness).toBe(1.6);
  expect(useDesignerStore.getState().currentDesignId).toBe(saved.id);
  const designs = expectOk(await listDesigns());
  expect(designs).toHaveLength(before + 1);
  expect(designs.find(({ id }) => id === saved.id)?.params?.wallThickness).toBe(1.6);
});
