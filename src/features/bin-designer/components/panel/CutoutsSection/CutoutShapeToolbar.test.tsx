import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CutoutShapeToolbar } from './CutoutShapeToolbar';
import type { InteractionMode } from './useCutoutInteraction';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('CutoutShapeToolbar', () => {
  const idleMode: InteractionMode = { type: 'idle' };
  const placingRect: InteractionMode = { type: 'placing', shape: 'rectangle' };
  const placingCircle: InteractionMode = { type: 'placing', shape: 'circle' };
  const gridSizeProps = { gridSize: 0.5, onGridSizeChange: vi.fn() };

  it('offers only the listed drawing tools', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        shapes={['rectangle', 'path']}
      />
    );
    expect(screen.getByTitle('binDesigner.cutouts.addRectangle')).toBeInTheDocument();
    expect(screen.queryByTitle('binDesigner.cutouts.addCircle')).not.toBeInTheDocument();
    expect(screen.queryByTitle('binDesigner.cutouts.addKnifeSlot')).not.toBeInTheDocument();
    expect(screen.queryByTitle('binDesigner.cutouts.addText')).not.toBeInTheDocument();
  });

  it('renders pointer, rectangle, circle, and snap buttons', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.getByTitle('binDesigner.cutouts.pointerTool')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.addRectangle')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.addCircle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'binDesigner.cutouts.snap' })).toHaveAttribute(
      'title',
      'binDesigner.cutouts.snapHint'
    );
  });

  it('pointer tool is active in idle mode', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    const pointerButton = screen.getByTitle('binDesigner.cutouts.pointerTool');
    expect(pointerButton).toHaveClass('bg-accent');
  });

  it('enters placing mode when clicking rectangle button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addRectangle'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'rectangle' });
  });

  it('enters placing mode when clicking circle button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addCircle'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'circle' });
  });

  it('enters placing mode when clicking polygon button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addPolygon'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'polygon' });
  });

  it('enters placing mode when clicking slot button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addSlot'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'slot' });
  });

  it('enters placing mode when clicking the trapezoid button, named with its Z key', () => {
    const onSelectShape = vi.fn();
    const { rerender } = render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addTrapezoid'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'trapezoid' });

    rerender(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        vertical
      />
    );
    expect(screen.getByText('binDesigner.cutouts.addTrapezoid (Z)')).toBeInTheDocument();
  });

  it('returns to idle mode when clicking pointer button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={placingRect}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.pointerTool'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'idle' });
  });

  it('deactivates placing mode when clicking active shape button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={placingRect}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addRectangle'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'idle' });
  });

  it('switches shape when clicking different shape while placing', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={placingRect}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addCircle'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'circle' });
  });

  it('toggles snap when clicking snap button', () => {
    const onSnapToggle = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={onSnapToggle}
        {...gridSizeProps}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.cutouts.snap' }));
    expect(onSnapToggle).toHaveBeenCalledWith(false);
  });

  it('snap button shows active state when snap is enabled', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    const snapButton = screen.getByRole('button', { name: 'binDesigner.cutouts.snap' });
    expect(snapButton).toHaveClass('bg-accent');
    expect(snapButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('snap button shows inactive state when snap is disabled', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={false}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    const snapButton = screen.getByRole('button', { name: 'binDesigner.cutouts.snap' });
    expect(snapButton).toHaveAttribute('aria-pressed', 'false');
    expect(snapButton).toHaveClass('border');
    expect(snapButton).not.toHaveClass('bg-accent');
  });

  it('keeps a short name on the snap button in the narrow toolbar', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        vertical
        {...gridSizeProps}
      />
    );
    expect(screen.getByRole('button', { name: 'binDesigner.cutouts.snap' })).toBeInTheDocument();
  });

  it('shows click-to-place hint when in placing mode', () => {
    render(
      <CutoutShapeToolbar
        mode={placingCircle}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.getByText('binDesigner.cutouts.dragToDraw')).toBeInTheDocument();
  });

  it('does not show click-to-place hint in idle mode', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.queryByText('binDesigner.cutouts.dragToDraw')).not.toBeInTheDocument();
  });

  it('renders Import SVG button when onImportSvg is provided', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        onImportSvg={vi.fn()}
      />
    );
    expect(screen.getByTitle('binDesigner.cutouts.importSvg')).toBeInTheDocument();
  });

  it('does not render Import SVG button when onImportSvg is not provided', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.queryByTitle('binDesigner.cutouts.importSvg')).not.toBeInTheDocument();
  });

  it('calls onImportSvg when Import SVG button is clicked', () => {
    const onImportSvg = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        onImportSvg={onImportSvg}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.importSvg'));
    expect(onImportSvg).toHaveBeenCalledOnce();
  });

  it('renders the scan-tool button when onScanTool is provided', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        onScanTool={vi.fn()}
      />
    );
    expect(screen.getByTitle('binDesigner.cutouts.scanImport.title')).toBeInTheDocument();
  });

  it('does not render the scan-tool button when onScanTool is not provided', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.queryByTitle('binDesigner.cutouts.scanImport.title')).not.toBeInTheDocument();
  });

  it('calls onScanTool when the scan button is clicked', () => {
    const onScanTool = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        onScanTool={onScanTool}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.scanImport.title'));
    expect(onScanTool).toHaveBeenCalledOnce();
  });

  it('shows the tool set button only with onToolSet, and calls it', () => {
    const onToolSet = vi.fn();
    const { rerender } = render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
      />
    );
    expect(screen.queryByTitle('binDesigner.toolSets.addTitle')).not.toBeInTheDocument();

    rerender(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        onToolSet={onToolSet}
      />
    );
    fireEvent.click(screen.getByTitle('binDesigner.toolSets.addTitle'));
    expect(onToolSet).toHaveBeenCalledOnce();
  });

  it('does not claim K for scan in the vertical tooltip, since K arms the knife slot', () => {
    render(
      <CutoutShapeToolbar
        mode={idleMode}
        onSelectShape={vi.fn()}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        {...gridSizeProps}
        vertical
        onScanTool={vi.fn()}
      />
    );

    expect(screen.getByText('binDesigner.cutouts.scanImport.title')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.addKnifeSlot (K)')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.scanImport.title (K)')).toBeNull();
  });
});

describe('CutoutShapeToolbar text tool', () => {
  it('enters placing mode when clicking the text button', () => {
    const onSelectShape = vi.fn();
    render(
      <CutoutShapeToolbar
        mode={{ type: 'idle' }}
        onSelectShape={onSelectShape}
        snapEnabled={true}
        onSnapToggle={vi.fn()}
        gridSize={0.5}
        onGridSizeChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTitle('binDesigner.cutouts.addText'));
    expect(onSelectShape).toHaveBeenCalledWith({ type: 'placing', shape: 'text' });
  });
});
