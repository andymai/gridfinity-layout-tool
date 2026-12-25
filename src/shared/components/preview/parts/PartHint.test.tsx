import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { PartHint } from '@/shared/components/preview/parts/PartHint';
import { useEndPartHintOnSelect } from '@/shared/components/preview/parts/partHintState';
import { resetAllStores } from '@/test/testUtils';

const device = vi.hoisted(() => ({ isTouchDevice: false }));
vi.mock('@/shared/hooks/useResponsive', () => ({ useResponsive: () => device }));

const ended = () => useSettingsStore.getState().settings.dismissedHints;

beforeEach(() => {
  resetAllStores();
  device.isTouchDevice = false;
});

it('says what a click does, or a tap', () => {
  const { unmount } = render(<PartHint />);
  expect(screen.getByRole('status')).toHaveTextContent('Click a part to edit it.');
  unmount();
  device.isTouchDevice = true;
  render(<PartHint />);
  expect(screen.getByRole('status')).toHaveTextContent('Tap a part to edit it.');
});

it('is over for good once it is closed', () => {
  const { unmount } = render(<PartHint />);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('status')).toBeNull();
  unmount();
  render(<PartHint />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(ended()).toEqual(['model-parts']);
});

it('is over for good with the first part that is selected', () => {
  useSettingsStore.getState().updateSetting('dismissedHints', ['paint-mode']);
  render(<PartHint />);
  const { rerender } = renderHook((isSelected) => useEndPartHintOnSelect(isSelected), {
    initialProps: false,
  });
  expect(screen.getByRole('status')).toBeInTheDocument();
  for (const isSelected of [true, false, true]) rerender(isSelected);
  expect(screen.queryByRole('status')).toBeNull();
  expect(ended()).toEqual(['paint-mode', 'model-parts']);
});
