// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { getStaticTranslation } from '@/i18n';
import { err, storageUnavailable } from '@/core/result';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { _resetDesignSaveGate, takeUnsavedEdit } from '../hooks/designSaveGate';
import * as DesignerStorage from '../storage/DesignerStorage';
import { useDesignerStore } from '../store/designer';
import { saveFirstDesign } from './saveFirstDesign';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));

beforeEach(() => {
  vi.restoreAllMocks();
  _resetDesignSaveGate();
  _resetSaversForTests();
  resetAllStores();
  useDesignerStore.setState({
    itemKind: 'bin',
    currentDesignId: null,
    params: DEFAULT_BIN_PARAMS,
  });
});

it('stores an edit made while the first save runs, in the same design', async () => {
  const before = expectOk(await DesignerStorage.listDesigns()).length;
  const saving = saveFirstDesign('New bin', getStaticTranslation);
  useDesignerStore.getState().setParam('wallThickness', 1.6);
  const saved = expectOk(await saving);
  expect(saved.params?.wallThickness).toBe(1.6);
  expect(useDesignerStore.getState().currentDesignId).toBe(saved.id);
  const designs = expectOk(await DesignerStorage.listDesigns());
  expect(designs).toHaveLength(before + 1);
  expect(designs.find(({ id }) => id === saved.id)?.params?.wallThickness).toBe(1.6);
});

it('makes a reload wait for the first save and for a rename during it', async () => {
  const stored: string[] = [];
  for (const name of ['Screws', 'Bolts']) {
    void saveFirstDesign(name, getStaticTranslation).then((saved) =>
      stored.push(expectOk(saved).name)
    );
  }
  expect(await saveEdits()).toBe(true);
  expect(stored).toEqual(['Screws', 'Bolts']);
});

it('stores one design when two first saves overlap, under the later name', async () => {
  const before = expectOk(await DesignerStorage.listDesigns()).length;
  const [first, second] = await Promise.all([
    saveFirstDesign('Untitled Bin', getStaticTranslation),
    saveFirstDesign('Screws', getStaticTranslation),
  ]);
  expect(expectOk(second).id).toBe(expectOk(first).id);
  const designs = expectOk(await DesignerStorage.listDesigns());
  expect(designs).toHaveLength(before + 1);
  expect(designs.find(({ id }) => id === expectOk(first).id)?.name).toBe('Screws');
  expect(useDesignerStore.getState().designName).toBe('Screws');
});

it('hands the autosave an edit that could not be written after the first save', async () => {
  const failure = err(storageUnavailable('indexedDB'));
  vi.spyOn(DesignerStorage, 'updateDesignParams').mockResolvedValueOnce(failure);
  const saving = saveFirstDesign('New bin', getStaticTranslation);
  useDesignerStore.getState().setParam('wallThickness', 1.6);
  expect(await saving).toEqual(failure);
  const { currentDesignId, params, saveStatus } = useDesignerStore.getState();
  expect(currentDesignId).not.toBeNull();
  expect(saveStatus).toBe('error');
  expect(takeUnsavedEdit()).toMatchObject({ designId: currentDesignId, params });
});

it('stores the last name asked for when it matches the first', async () => {
  const saves = await Promise.all(
    ['Screws', 'Bolts', 'Screws'].map((name) => saveFirstDesign(name, getStaticTranslation))
  );
  const { id } = expectOk(saves[2]);
  const designs = expectOk(await DesignerStorage.listDesigns());
  expect(designs.find((design) => design.id === id)?.name).toBe('Screws');
});
