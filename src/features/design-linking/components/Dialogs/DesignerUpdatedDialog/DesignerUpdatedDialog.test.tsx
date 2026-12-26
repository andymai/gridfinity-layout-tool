import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DesignerUpdatedDialog } from './DesignerUpdatedDialog';
import { useLinkingStore } from '../../../store';
import { binId, designId } from '@/core/types';

// Mock useBinLinking
const mockEditLinkedDesign = vi.fn();
vi.mock('../../../hooks', () => ({
  useBinLinking: () => ({
    editLinkedDesign: mockEditLinkedDesign,
  }),
}));

describe('DesignerUpdatedDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLinkingStore.setState({ pendingDesignerUpdated: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not render when pendingDesignerUpdated is null', () => {
    render(<DesignerUpdatedDialog />);
    expect(screen.queryByText('Designer updated')).not.toBeInTheDocument();
  });

  it('renders dialog when pendingDesignerUpdated is set', () => {
    useLinkingStore.setState({
      pendingDesignerUpdated: {
        binId: binId('bin-1'),
        designId: designId('design-1'),
        designName: 'My Custom Bin',
      },
    });

    render(<DesignerUpdatedDialog />);
    expect(screen.getByText('Designer updated')).toBeInTheDocument();
    expect(screen.getByText(/My Custom Bin/)).toBeInTheDocument();
  });

  it('says how many cutouts the new size clips', () => {
    useLinkingStore.setState({
      pendingDesignerUpdated: {
        binId: binId('bin-1'),
        designId: designId('design-1'),
        designName: 'My Custom Bin',
        clippedCutouts: 2,
      },
    });

    render(<DesignerUpdatedDialog />);
    expect(screen.getByText('2 cutouts will be clipped')).toBeInTheDocument();
    expect(screen.queryByText('The compartments are too small')).not.toBeInTheDocument();
  });

  it('says when the new size makes the compartments too small', () => {
    useLinkingStore.getState().showDesignerUpdatedDialog(binId('bin-1'), designId('d'), 'Pens', {
      clippedCutouts: 0,
      compartmentsTooSmall: true,
    });

    render(<DesignerUpdatedDialog />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByText('The compartments are too small')).toBeInTheDocument();
  });

  it('hides dialog on dismiss', () => {
    useLinkingStore.setState({
      pendingDesignerUpdated: {
        binId: binId('bin-1'),
        designId: designId('design-1'),
        designName: 'My Custom Bin',
      },
    });

    render(<DesignerUpdatedDialog />);
    fireEvent.click(screen.getByText('Dismiss'));

    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
  });

  it('navigates to designer on "Edit design" click, naming the resized bin', () => {
    useLinkingStore.setState({
      pendingDesignerUpdated: {
        binId: binId('bin-1'),
        designId: designId('design-1'),
        designName: 'My Custom Bin',
      },
    });

    render(<DesignerUpdatedDialog />);
    fireEvent.click(screen.getByText('Edit design'));

    expect(mockEditLinkedDesign).toHaveBeenCalledWith('design-1', 'bin-1');
    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
  });

  it('includes design name in description', () => {
    useLinkingStore.setState({
      pendingDesignerUpdated: {
        binId: binId('bin-1'),
        designId: designId('design-1'),
        designName: 'Screwdriver Holder',
      },
    });

    render(<DesignerUpdatedDialog />);
    expect(screen.getByText(/Screwdriver Holder/)).toBeInTheDocument();
  });
});
