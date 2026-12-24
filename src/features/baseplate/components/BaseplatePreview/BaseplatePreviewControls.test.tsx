import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BaseplatePreviewControls } from './BaseplatePreviewControls';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

type Props = Parameters<typeof BaseplatePreviewControls>[0];

function renderControls(overrides: Partial<Props> = {}) {
  const props: Props = {
    activePreset: 'isometric',
    isSplit: false,
    splitViewMode: 'assembled',
    filamentColor: '#d4d8dc',
    projection: 'perspective',
    wireframe: false,
    xray: false,
    cutOn: false,
    cutPanelOpen: false,
    measuring: false,
    onCameraPreset: vi.fn(),
    onResetView: vi.fn(),
    onViewModeChange: vi.fn(),
    onColorChange: vi.fn(),
    onToggleProjection: vi.fn(),
    onToggleWireframe: vi.fn(),
    onToggleXray: vi.fn(),
    onCutPress: vi.fn(),
    onToggleMeasure: vi.fn(),
    ...overrides,
  };
  render(<BaseplatePreviewControls {...props} />);
  return props;
}

const button = (name: string) => screen.getByRole('button', { name });
const preset = (view: string) => screen.getByTitle(new RegExp(`^baseplate.${view} `));

const originalWidth = window.innerWidth;
const setWindowWidth = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
afterEach(() => setWindowWidth(originalWidth));

describe.each([
  ['desktop', 1200],
  ['tablet', 800],
  ['phone', 600],
])('BaseplatePreviewControls on a %s', (_name, width) => {
  beforeEach(() => setWindowWidth(width));

  // jsdom applies no stylesheet, so a breakpoint class that hides the toolbar
  // at a width where this component renders it would pass every other test.
  it('leaves no CSS breakpoint to hide the toolbar', () => {
    renderControls();
    expect(button('baseplate.resetView').closest('[class*="md:"]')).toBeNull();
  });

  it('marks the active camera view and asks for another one', () => {
    const { onCameraPreset } = renderControls({ activePreset: 'top' });
    expect(preset('topView')).toHaveAttribute('aria-pressed', 'true');
    expect(preset('frontView')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(preset('frontView'));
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

  it('shows the state of the wireframe and the cut, and reports a press', () => {
    const { onToggleWireframe, onCutPress } = renderControls({ wireframe: true, cutOn: true });
    const wire = button('binDesigner.toggleWireframeModeKeyboardShortcut');
    const cut = button('previewCut.title');
    expect(wire).toHaveAttribute('aria-pressed', 'true');
    expect(cut).toHaveAttribute('aria-pressed', 'true');
    expect(cut).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(wire);
    fireEvent.click(cut);
    expect(onToggleWireframe).toHaveBeenCalledOnce();
    expect(onCutPress).toHaveBeenCalledOnce();
  });

  it('shows whether the measuring tool is on, and reports a press', () => {
    const { onToggleMeasure } = renderControls({ measuring: true });
    const measure = button('binDesigner.measure.toggleAria');
    expect(measure).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(measure);
    expect(onToggleMeasure).toHaveBeenCalledOnce();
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

describe.each([
  ['desktop', 1200],
  ['tablet', 800],
])('the colour list on a %s', (_name, width) => {
  it('closes on a click outside the toolbar', () => {
    setWindowWidth(width);
    renderControls();
    fireEvent.click(button('baseplate.filamentColor'));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
