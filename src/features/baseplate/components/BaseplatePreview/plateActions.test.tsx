import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { HelpTargetMarker } from '@/shared/help/HelpTargetMarker';
import { PLATE_CONTROL } from '../BaseplatePanel/plateControls';
import { showPlateControl } from './plateActions';

beforeEach(() => {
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
