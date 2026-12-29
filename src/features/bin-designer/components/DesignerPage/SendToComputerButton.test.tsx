import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { SendToComputerButton } from '@/features/bin-designer/components/DesignerPage/SendToComputerButton';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { DesignPreviewSession } from '@/features/bin-designer/store/designPreview';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/pwa/staleRecovery', { spy: true });
const { loaded, sendDesign } = vi.hoisted(() => ({ loaded: vi.fn(), sendDesign: vi.fn() }));
vi.mock('@/features/bin-designer/utils/sendDesign', () => {
  loaded();
  return { sendDesign };
});

const button = () => screen.getByRole('button', { name: 'Send to my computer' });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('SendToComputerButton', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignPreviewStore.setState({ session: null });
    sendDesign.mockReset().mockResolvedValue(undefined);
  });

  it('loads the code for the link before the first tap', async () => {
    render(<SendToComputerButton />);
    await vi.waitFor(() => expect(loaded).toHaveBeenCalledTimes(1));
    expect(sendDesign).not.toHaveBeenCalled();
    fireEvent.click(button());
    await vi.waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(1));
  });

  it('ignores a tap while the share menu is open', async () => {
    let close = (): void => {};
    sendDesign.mockReturnValueOnce(new Promise<void>((resolve) => (close = resolve)));
    render(<SendToComputerButton />);
    fireEvent.click(button());
    await settle();
    fireEvent.click(button());
    await settle();
    expect(sendDesign).toHaveBeenCalledTimes(1);
    close();
    await settle();
    fireEvent.click(button());
    await vi.waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(2));
  });

  it('says so and gets the new release when the code does not load', async () => {
    vi.mocked(recoverStaleBundle).mockResolvedValue(true);
    sendDesign.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    render(<SendToComputerButton />);
    fireEvent.click(button());
    await vi.waitFor(() => expect(recoverStaleBundle).toHaveBeenCalledTimes(1));
    const { toasts } = useToastStore.getState();
    expect(toasts.map(({ message }) => message)).toEqual(['Something went wrong. Try again.']);
  });

  it('waits while a proposed design covers the open one', () => {
    useDesignPreviewStore.setState({ session: {} as DesignPreviewSession });
    render(<SendToComputerButton />);
    expect(button()).toBeDisabled();
  });
});
