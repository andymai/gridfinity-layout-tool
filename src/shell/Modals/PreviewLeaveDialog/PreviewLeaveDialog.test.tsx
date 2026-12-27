import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { PreviewLeaveDialog } from './PreviewLeaveDialog';

beforeEach(resetAllStores);

describe('PreviewLeaveDialog', () => {
  it.each([
    ['Discard', true],
    ['Keep viewing', false],
  ])('asks about the open preview, and %s answers %s', (button, leave) => {
    useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Workbench');
    render(<PreviewLeaveDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const answer = vi.fn();
    act(() => useSharedPreviewStore.setState({ leaveQuestion: answer }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Your changes to "Workbench" are not saved. They will be lost when you open another layout.'
    );
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(leave);
  });
});
