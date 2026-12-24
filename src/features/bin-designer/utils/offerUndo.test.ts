import { beforeEach, expect, it } from 'vitest';
import { useToastStore } from '@/core/store';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { offerUndo } from './offerUndo';

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

const store = () => useDesignerStore.getState();
const toasts = () => useToastStore.getState().toasts;

it('takes back the edit that it tells about', async () => {
  const before = store().params.base.stackingLip;
  store().updateBase({ stackingLip: !before });
  offerUndo('Removed: Stacking lip', 'Undo');
  expect(toasts()).toMatchObject([{ message: 'Removed: Stacking lip', action: { label: 'Undo' } }]);
  await toasts()[0].action?.onClick();
  expect(store().params.base.stackingLip).toBe(before);
  expect(toasts()).toEqual([]);
});

it('goes once a color picker opens, whose Cancel would leave Undo nothing to take back', () => {
  store().updateScoop({ enabled: true });
  offerUndo('Removed: Scoop', 'Undo');
  store().startTransaction();
  expect(toasts()).toEqual([]);
});

it('goes once there is a later edit, which Undo would take back instead', () => {
  store().updateScoop({ enabled: true });
  offerUndo('Removed: Scoop', 'Undo');
  store().setParam('height', 9);
  expect(toasts()).toEqual([]);
});
