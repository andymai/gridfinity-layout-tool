import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SendToComputerButton } from '@/features/bin-designer/components/DesignerPage/SendToComputerButton';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { DesignPreviewSession } from '@/features/bin-designer/store/designPreview';
import { sendDesign } from '@/features/bin-designer/utils/sendDesign';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/features/bin-designer/utils/sendDesign', () => ({ sendDesign: vi.fn() }));

const button = () => screen.getByRole('button', { name: 'Send to my computer' });
const loaded = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('SendToComputerButton', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignPreviewStore.setState({ session: null });
    useToastStore.setState({ toasts: [] });
    vi.mocked(sendDesign).mockReset().mockResolvedValue();
  });

  it('sends in the task of the first tap, because the code is there before it', async () => {
    render(<SendToComputerButton />);
    await loaded();
    fireEvent.click(button());
    expect(sendDesign).toHaveBeenCalledTimes(1);
  });

  it('ignores a tap while the share menu is open', async () => {
    let close = (): void => {};
    vi.mocked(sendDesign).mockReturnValueOnce(new Promise((resolve) => (close = resolve)));
    render(<SendToComputerButton />);
    await loaded();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(sendDesign).toHaveBeenCalledTimes(1);
    close();
    await loaded();
    fireEvent.click(button());
    expect(sendDesign).toHaveBeenCalledTimes(2);
  });

  it('says so when the design could not be sent', async () => {
    vi.mocked(sendDesign).mockRejectedValue(new Error('no chunk'));
    render(<SendToComputerButton />);
    fireEvent.click(button());
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        "Couldn't send the design. Try again.",
      ])
    );
  });

  it('waits while a proposed design covers the open one', () => {
    useDesignPreviewStore.setState({ session: {} as DesignPreviewSession });
    render(<SendToComputerButton />);
    expect(button()).toBeDisabled();
  });
});
