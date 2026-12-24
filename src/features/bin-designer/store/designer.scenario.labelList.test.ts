import { describe, it, expect, beforeEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { exportDesignJSON, parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { withLabelListLine } from '@/shared/utils/labelList';
import { resetAllStores } from '@/test/testUtils';
import { testT as t } from '@/test/i18nTestUtils';

const LIST = [
  ['M2', 'M3', 'M4'],
  ['M5', 'M6', 'M8'],
];

describe('DesignerStore - label list', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().setCompartmentGrid(3, 1);
  });

  it('adds an undo step and does not build the model again', () => {
    const before = useDesignerStore.getState();
    const pastLen = before.history.past.length;
    const epoch = before.generation.epoch;

    before.setLabelList(LIST);

    const after = useDesignerStore.getState();
    expect(after.params.labelList).toEqual(LIST);
    expect(after.history.past.length).toBe(pastLen + 1);
    expect(after.generation.epoch).toBe(epoch);

    after.undo();
    expect(useDesignerStore.getState().params.labelList).toBeUndefined();
  });

  it('cleans the list like a compartment label and skips an unchanged list', () => {
    const { setLabelList } = useDesignerStore.getState();
    setLabelList([['x'.repeat(60), ''], ['', ''], ['b']]);
    expect(useDesignerStore.getState().params.labelList).toEqual([['x'.repeat(50)], ['b']]);

    const pastLen = useDesignerStore.getState().history.past.length;
    setLabelList([['x'.repeat(50)], ['b']]);
    expect(useDesignerStore.getState().history.past.length).toBe(pastLen);

    setLabelList([]);
    expect('labelList' in useDesignerStore.getState().params).toBe(false);
  });

  it('keeps the list when two compartments merge', () => {
    const { setLabelList, mergeCells } = useDesignerStore.getState();
    setLabelList(LIST);
    mergeCells([0, 1]);

    const { params } = useDesignerStore.getState();
    expect(params.compartments.cells).toEqual([0, 0, 1]);
    expect(params.labelList).toEqual(LIST);
    expect(withLabelListLine(params, 1).compartments.compartmentTexts).toEqual(['M5', 'M6']);
  });

  it('survives an export and import of the design file and a reload', () => {
    useDesignerStore.getState().setLabelList(LIST);
    const { params } = useDesignerStore.getState();

    const parsed = parseDesignJSON(exportDesignJSON('Screws', params), t);
    expect(parsed.design?.params.labelList).toEqual(LIST);

    const reloaded = migrateParams(JSON.parse(JSON.stringify(params)));
    expect(reloaded.labelList).toEqual(LIST);
    expect(withLabelListLine(reloaded, 1).compartments.compartmentTexts).toEqual([
      'M5',
      'M6',
      'M8',
    ]);
  });
});
