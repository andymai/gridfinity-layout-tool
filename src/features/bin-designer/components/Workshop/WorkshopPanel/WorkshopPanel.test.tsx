import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { bridgeManager } from '@/shared/generation/bridge';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { WorkshopPanel } from './WorkshopPanel';

vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });

describe('WorkshopPanel', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().newDesign('assembly');
  });

  it('renders nothing for a bin design', () => {
    useDesignerStore.getState().newDesign('bin');
    const { container } = render(<WorkshopPanel />);
    expect(container.querySelector('[data-testid="workshop-panel"]')).toBeNull();
  });

  it('arms a palette part type on click and disarms on second click', () => {
    render(<WorkshopPanel />);
    const post = screen.getByRole('button', { name: 'Post' });
    fireEvent.click(post);
    expect(useDesignerStore.getState().ui.workshopPendingPartType).toBe('post');
    fireEvent.click(post);
    expect(useDesignerStore.getState().ui.workshopPendingPartType).toBeNull();
  });

  it('lists placed parts and selects one from the tree', () => {
    const blockId = useDesignerStore.getState().addAssemblyPart('block', null);
    const postId = useDesignerStore.getState().addAssemblyPart('post', blockId);
    useDesignerStore.getState().setSelectedAssemblyPartId(null);
    render(<WorkshopPanel />);
    // Tree rows carry a dims suffix ("Post ⌀8×40"); the palette stays bare.
    const postButtons = screen.getAllByRole('button', { name: /^Post/ });
    expect(postButtons).toHaveLength(2);
    const treeRow = postButtons.find((b) => /⌀/.test(b.textContent ?? ''));
    if (!treeRow) throw new Error('unreachable');
    fireEvent.click(treeRow);
    expect(useDesignerStore.getState().ui.selectedAssemblyPartId).toBe(postId);
  });

  it('badges a part with printability warnings', () => {
    const id = useDesignerStore.getState().addAssemblyPart('post', null, { x: 84, y: 42 });
    if (!id) throw new Error('unreachable');
    useDesignerStore.getState().moveAssemblyPart(id, { seatZ: 15 });
    render(<WorkshopPanel />);
    expect(screen.getByText('Floats above its seat')).toBeInTheDocument();
  });

  it('shows the inspector for the selected part', () => {
    useDesignerStore.getState().addAssemblyPart('fin', null);
    render(<WorkshopPanel />);
    expect(screen.getByText('Lean angle')).toBeInTheDocument();
  });

  describe('an export that fails', () => {
    const acquire = vi.spyOn(bridgeManager, 'acquire');
    const release = vi.spyOn(bridgeManager, 'release');

    beforeEach(() => {
      vi.mocked(captureException).mockClear();
      release.mockReset();
      useToastStore.setState({ toasts: [] });
    });
    afterEach(() => acquire.mockReset());

    async function exportStep(): Promise<void> {
      render(<WorkshopPanel />);
      fireEvent.click(screen.getByRole('button', { name: 'STEP' }));
      await waitFor(() =>
        expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
          'Export failed. Try again.',
        ])
      );
    }

    function rejectExport(error: Error): void {
      acquire.mockResolvedValue({
        exportItem: () => Promise.reject(error),
      } as Partial<GenerationBridge> as GenerationBridge);
    }

    it('shows a toast and reports the error once', async () => {
      const error = new Error('Item export failed: boolean failed');
      rejectExport(error);
      await exportStep();
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [error, { source: 'workshop_export', export_format: 'step' }],
      ]);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it('reports an engine that does not start under its own source', async () => {
      const error = new Error('Worker failed to initialize');
      acquire.mockRejectedValue(error);
      await exportStep();
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [error, { source: 'workshop_export_engine_start', export_format: 'step' }],
      ]);
      expect(release).not.toHaveBeenCalled();
    });

    it('reports nothing when a newer export replaced it', async () => {
      rejectExport(new Error('Export superseded'));
      await exportStep();
      expect(captureException).not.toHaveBeenCalled();
    });
  });
});
