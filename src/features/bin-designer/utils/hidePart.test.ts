import { beforeEach, expect, it } from 'vitest';
import { useToastStore } from '@/core/store';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { offerShow, setPartHidden } from './hidePart';

const store = () => useDesignerStore.getState();
const hidden = () => store().ui.hiddenParts;
const toasts = () => useToastStore.getState().toasts;
const hide = (part: 'lid' | 'feet'): void => {
  setPartHidden(store(), part, true);
  offerShow(part, `Hidden: ${part}`, 'Show');
};

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

it('hides a part once, and shows only the one asked for', () => {
  setPartHidden(store(), 'lid', true);
  setPartHidden(store(), 'feet', true);
  setPartHidden(store(), 'lid', true);
  expect(hidden()).toEqual(['feet', 'lid']);
  setPartHidden(store(), 'feet', false);
  expect(hidden()).toEqual(['lid']);
});

it('offers the last hidden part back', async () => {
  hide('lid');
  hide('feet');
  expect(toasts()).toMatchObject([{ message: 'Hidden: feet', action: { label: 'Show' } }]);
  await toasts()[0].action?.onClick();
  expect(hidden()).toEqual(['lid']);
  expect(toasts()).toEqual([]);
});

it('takes the offer away once the part shows again, but not for an edit', () => {
  hide('lid');
  store().setParam('height', 9);
  expect(toasts()).toHaveLength(1);
  setPartHidden(store(), 'lid', false);
  expect(toasts()).toEqual([]);
});
