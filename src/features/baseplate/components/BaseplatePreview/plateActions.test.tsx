import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { HelpTargetMarker } from '@/shared/help/HelpTargetMarker';
import { useViewStore } from '@/core/store/view';
import { resetAllStores } from '@/test/testUtils';
import { BaseplatePanelFrame } from '../BaseplatePanelFrame/BaseplatePanelFrame';
import { PLATE_CONTROL } from '../BaseplatePanel/plateControls';
import { showPlateControl } from './plateActions';

beforeEach(() => {
  resetAllStores();
  Element.prototype.scrollIntoView = vi.fn();
});

it('opens the section of the panel that a setting is folded away in', async () => {
  render(
    <StickyGroupHeader title="Base" defaultExpanded={false}>
      <HelpTargetMarker id={PLATE_CONTROL.magnets}>
        <button type="button">Magnet holes</button>
      </HelpTargetMarker>
    </StickyGroupHeader>
  );
  const section = screen.getByRole('button', { name: 'Base' });
  expect(section).toHaveAttribute('aria-expanded', 'false');
  act(() => showPlateControl(PLATE_CONTROL.magnets, { focus: true }));
  expect(section).toHaveAttribute('aria-expanded', 'true');
  await waitFor(() => expect(screen.getByText('Magnet holes')).toHaveFocus());
});

it.each([
  ['stay behind their rail for a selection', { focus: false, opensPanel: false }, false],
  ['come back for Edit', { focus: true }, true],
  ['come back for an added feature', { focus: false }, true],
])('settings beside a dock %s', (_, options, shown) => {
  render(
    <BaseplatePanelFrame>
      <HelpTargetMarker id={PLATE_CONTROL.magnets}>
        <button type="button">Magnet holes</button>
      </HelpTargetMarker>
    </BaseplatePanelFrame>
  );
  act(() => useViewStore.getState().setLeftPanelYielded(true));
  act(() => showPlateControl(PLATE_CONTROL.magnets, options));
  expect(useViewStore.getState().leftPanelPeek).toBe(shown);
});
