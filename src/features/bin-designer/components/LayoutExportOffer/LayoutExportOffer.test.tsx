import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { useViewStore } from '@/core/store/view';
import { designId, layoutId } from '@/core/types';
import { LayoutExportOffer } from '@/features/bin-designer/components/LayoutExportOffer';
import { trackDesignWrite } from '@/features/bin-designer/hooks/designSaveGate';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

const openLayout = (id: string, ...designs: string[]): void => {
  const bins = designs.map((design) => createTestBin({ linkedDesignId: designId(design) }));
  useLayoutStore.setState({ layout: createTestLayout({ bins }), activeLayoutId: layoutId(id) });
};
const becomePhone = (): void => {
  vi.stubGlobal('innerWidth', 400);
  window.dispatchEvent(new Event('resize'));
};

beforeEach(() => {
  resetAllStores();
  window.history.replaceState(null, '', '/designer');
});
afterEach(() => void vi.unstubAllGlobals());

it.each<[string, boolean, (() => void)?]>([
  ['opens the layout after the save', true],
  ['opens nothing after a save that fails', false],
  ['opens nothing when no bin is left', true, () => openLayout('drawer', 'a', 'b')],
  ['opens nothing when another layout opens', true, () => openLayout('shelf', 'c')],
  ['opens nothing on a window as narrow as a phone', true, becomePhone],
  ['opens nothing when the designer closes', true, cleanup],
])('%s', async (_case, saved, change) => {
  openLayout('drawer', 'a', 'b', 'c');
  const downloads = { layoutId: layoutId('drawer'), designIds: [designId('a'), designId('b')] };
  const onLeave = vi.fn();
  render(<LayoutExportOffer downloads={downloads} format="3mf" onLeave={onLeave} />);
  act(() => openLayout('drawer', 'a', 'b', 'c', 'd'));
  const save = Promise.withResolvers<boolean>();
  trackDesignWrite(save.promise);
  const button = screen.getByRole('button', { name: 'Download all 4 bins of this layout' });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  act(() => change?.());
  await vi.waitFor(() => expect(button.isConnected).toBe(change === undefined));
  await act(async () => save.resolve(saved));
  const opens = saved && change === undefined;
  expect(onLeave).toHaveBeenCalledTimes(opens ? 1 : 0);
  expect(window.location.pathname).toBe(opens ? '/' : '/designer');
  expect(useViewStore.getState().layoutExportFormat).toBe(opens ? '3mf' : null);
  expect(useToastStore.getState().toasts[0]?.message).toBe(saved ? undefined : 'Save failed');
});
