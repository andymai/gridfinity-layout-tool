// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { err, storageNotSaved, storageQuotaExceeded } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { EXAMPLE_DESIGNS } from '@/features/bin-designer/data/examples';
import { exampleToDesign } from '@/features/bin-designer/utils/exampleToDesign';
import { resetAllStores } from '@/test/testUtils';
import { ExampleGalleryContent } from './ExampleGalleryContent';

vi.mock('@/features/bin-designer/utils/exampleToDesign', () => ({
  exampleToDesign: vi.fn().mockResolvedValue({ ok: true, value: { id: 'd1' } }),
}));

// The real viewer mounts an R3F Canvas, whose react-use-measure arms a 50 ms
// timer that unmount does not clear. When it fires after the jsdom teardown,
// it throws "HTMLElement is not defined" and fails the run.
vi.mock('./Example3DViewer', () => ({
  Example3DViewer: () => <div data-testid="example-3d-viewer" />,
}));

describe('ExampleGalleryContent', () => {
  beforeEach(() => resetAllStores());

  // Count only card thumbnails, not incidental icon SVGs that may expose role="img".
  const cardThumbCount = (container: HTMLElement): number =>
    container.querySelectorAll('[data-example-card] img').length;

  it('renders at least one example card without any dialog chrome of its own', () => {
    const { container } = render(<ExampleGalleryContent onRequestClose={vi.fn()} />);
    expect(cardThumbCount(container)).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('filtering by a technique pill narrows the grid', () => {
    const { container } = render(<ExampleGalleryContent onRequestClose={vi.fn()} />);
    const totalImages = cardThumbCount(container);

    const slottedCount = EXAMPLE_DESIGNS.filter((e) => e.techniques.includes('slotted')).length;

    const slottedPill = screen.getByRole('tab', { name: 'Slotted' });
    fireEvent.click(slottedPill);

    expect(cardThumbCount(container)).toBe(slottedCount);
    expect(slottedCount).toBeLessThan(totalImages);
  });

  it('selecting a card opens the preview overlay and back returns to the grid', () => {
    const { container } = render(<ExampleGalleryContent onRequestClose={vi.fn()} />);
    const firstCard = container.querySelector('[data-example-card]');
    expect(firstCard).not.toBeNull();
    if (firstCard) fireEvent.click(firstCard);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('example-3d-viewer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to gallery' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['adds no second message when the open design is unsaved', storageNotSaved(), []],
    [
      'says that the example was not created when its own save fails',
      storageQuotaExceeded(),
      ['Could not create a design from this example.'],
    ],
  ])('stays open and %s', async (_name, error, messages) => {
    vi.mocked(exampleToDesign).mockResolvedValueOnce(err(error));
    const onRequestClose = vi.fn();
    const { container } = render(<ExampleGalleryContent onRequestClose={onRequestClose} />);
    const firstCard = container.querySelector('[data-example-card]');
    if (firstCard) fireEvent.click(firstCard);
    fireEvent.click(screen.getByRole('button', { name: 'Use as new design' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Use as new design' })).toBeEnabled()
    );
    expect(exampleToDesign).toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(messages);
    expect(onRequestClose).not.toHaveBeenCalled();
  });
});
