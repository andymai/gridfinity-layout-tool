import { describe, it, expect, beforeEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  INITIAL_LABEL_LIST_PREVIEW_STATE,
  recordLabelListReport,
  useLabelListPreviewStore,
  withPreviewLine,
} from '@/features/bin-designer/store/labelListPreview';
import { resetAllStores } from '@/test/testUtils';

describe('labelListPreview', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useLabelListPreviewStore.setState(INITIAL_LABEL_LIST_PREVIEW_STATE);
    const store = useDesignerStore.getState();
    store.setCompartmentGrid(3, 1);
    store.updateLabel({ enabled: true });
    store.setCompartmentText(0, 'Saved');
  });

  it('builds the line texts without changing the saved labels', () => {
    const { params } = useDesignerStore.getState();
    const built = withPreviewLine(params, ['M2', 'M3', 'M4'], 0.4);

    expect(built.compartments.compartmentTexts).toEqual(['M2', 'M3', 'M4']);
    expect(useDesignerStore.getState().params.compartments.compartmentTexts).toEqual(['Saved']);
    expect(withPreviewLine(params, null, 0.4)).toBe(params);
  });

  it('drops the reports of an older build of the design', () => {
    recordLabelListReport(1, ['a'], [{ scope: 'compartment', index: 0 }]);
    recordLabelListReport(2, ['b', ''], []);
    expect(useLabelListPreviewStore.getState()).toMatchObject({
      reportEpoch: 2,
      reports: { '["b"]': [] },
    });
  });
});
