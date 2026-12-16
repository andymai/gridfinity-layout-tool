import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BaseplatePreviewControls } from './BaseplatePreviewControls';

let isDesktop = true;
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isDesktop, isTouchDevice: !isDesktop }),
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

type Props = Parameters<typeof BaseplatePreviewControls>[0];

function renderControls(overrides: Partial<Props> = {}) {
  const props: Props = {
    activePreset: 'isometric',
    isSplit: false,
    splitViewMode: 'assembled',
    filamentColor: '#d4d8dc',
    projection: 'perspective',
    xray: false,
    onCameraPreset: vi.fn(),
    onResetView: vi.fn(),
    onViewModeChange: vi.fn(),
    onColorChange: vi.fn(),
    onToggleProjection: vi.fn(),
    onToggleXray: vi.fn(),
    ...overrides,
  };
  render(<BaseplatePreviewControls {...props} />);
  return props;
}

const button = (name: string) => screen.getByRole('button', { name });

describe.each([
  ['desktop', true],
  ['phone', false],
])('BaseplatePreviewControls on a %s', (_name, desktop) => {
  beforeEach(() => {
    isDesktop = desktop;
  });

  it('marks the active camera view and asks for another one', () => {
    const { onCameraPreset } = renderControls({ activePreset: 'top' });
    expect(button('baseplate.topView')).toHaveAttribute('aria-pressed', 'true');
    expect(button('baseplate.frontView')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button('baseplate.frontView'));
    expect(onCameraPreset).toHaveBeenCalledExactlyOnceWith('front');
  });

  it('offers the exploded view only for a split plate', () => {
    renderControls();
    expect(screen.queryByRole('button', { name: 'baseplate.viewExploded' })).toBeNull();
  });

  it('changes a split plate to the exploded view', () => {
    const { onViewModeChange } = renderControls({ isSplit: true });
    expect(button('baseplate.viewAssembled')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('baseplate.viewExploded'));
    expect(onViewModeChange).toHaveBeenCalledExactlyOnceWith('exploded');
  });

  it('shows the state of x-ray and projection', () => {
    const { onToggleXray, onToggleProjection } = renderControls({
      xray: true,
      projection: 'orthographic',
    });
    const xray = button('baseplate.toggleXrayKeyboardShortcut');
    const projection = button('baseplate.toggleProjectionKeyboardShortcut');
    expect(xray).toHaveAttribute('aria-pressed', 'true');
    expect(projection).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(xray);
    fireEvent.click(projection);
    expect(onToggleXray).toHaveBeenCalledOnce();
    expect(onToggleProjection).toHaveBeenCalledOnce();
  });

  it('closes the colour list after a choice', () => {
    const { onColorChange } = renderControls();
    const toggle = button('baseplate.filamentColor');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(onColorChange).toHaveBeenCalledOnce();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
