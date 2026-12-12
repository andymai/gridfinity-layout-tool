import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { LabelPlatesControls } from './LabelPlatesControls';

function setSocketModeParams() {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        compartmentTexts: ['SCREWS'],
      },
    },
  });
}

describe('LabelPlatesControls', () => {
  beforeEach(() => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('renders nothing outside socket mode', () => {
    const { container } = render(<LabelPlatesControls />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists derived plates with width and text (blank fallback)', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    expect(screen.getByText('Label plates')).toBeInTheDocument();
    expect(screen.getByText('SCREWS')).toBeInTheDocument();
    expect(screen.getAllByText('1U')).toHaveLength(2);
    expect(screen.getByText('(blank)')).toBeInTheDocument();
  });

  it('hides the plates from the 3D preview without touching the design', () => {
    setSocketModeParams();
    const paramsBefore = useDesignerStore.getState().params;
    render(<LabelPlatesControls />);

    const toggle = screen.getByRole('switch', { name: 'Show in 3D preview' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);

    expect(useDesignerStore.getState().ui.showLabelPlates).toBe(false);
    expect(useDesignerStore.getState().params).toBe(paramsBefore);
    useDesignerStore.getState().setShowLabelPlates(true);
  });

  it('disables preview/export when no bridge is active', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    expect(screen.getByRole('button', { name: 'Preview plates' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export plates' })).toBeDisabled();
  });

  it('stacks the preview and export buttons rather than wrapping their labels', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    const preview = screen.getByRole('button', { name: 'Preview plates' });
    const exportButton = screen.getByRole('button', { name: 'Export plates' });
    expect(preview.parentElement).toHaveClass('flex', 'flex-wrap');
    for (const button of [preview, exportButton]) {
      expect(button).toHaveClass('flex-1', 'min-w-fit');
      expect(button).not.toHaveClass('w-full');
    }
  });
});
