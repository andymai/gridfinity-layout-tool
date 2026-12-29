import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { SendToComputerButton } from '@/features/bin-designer/components/DesignerPage/SendToComputerButton';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { DesignPreviewSession } from '@/features/bin-designer/store/designPreview';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/pwa/staleRecovery', { spy: true });
const load = vi.fn<() => Promise<void>>();
const sendDesign = vi.fn();

const button = () => screen.getByRole('button', { name: 'Send to my computer' });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const renderReady = async () => {
  render(<SendToComputerButton />);
  await waitFor(() => expect(button()).toBeEnabled());
};
const messages = () => useToastStore.getState().toasts.map(({ message }) => message);

describe('SendToComputerButton', () => {
  beforeEach(() => {
    resetAllStores();
    vi.resetModules();
    vi.doMock('@/features/bin-designer/utils/sendDesign', async () => {
      await load();
      return { sendDesign };
    });
    useDesignPreviewStore.setState({ session: null });
    load.mockReset().mockResolvedValue(undefined);
    sendDesign.mockReset().mockResolvedValue(undefined);
    vi.mocked(recoverStaleBundle).mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    useDesignPreviewStore.setState({ session: null });
  });

  it('takes no tap until the code for the link is there', async () => {
    let arrive = (): void => {};
    load.mockReturnValueOnce(new Promise<void>((resolve) => (arrive = resolve)));
    render(<SendToComputerButton />);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    arrive();
    await waitFor(() => expect(button()).toBeEnabled());
    expect(sendDesign).not.toHaveBeenCalled();
    fireEvent.click(button());
    await vi.waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('takes a tap after the code did not load, and reports the error', async () => {
    load.mockRejectedValue(new Error('offline'));
    await renderReady();
    expect(messages()).toEqual([]);
    fireEvent.click(button());
    await vi.waitFor(() => expect(messages()).toEqual(['Something went wrong. Try again.']));
    expect(sendDesign).not.toHaveBeenCalled();
  });

  it('ignores a tap while the share menu is open', async () => {
    let close = (): void => {};
    sendDesign.mockReturnValueOnce(new Promise<void>((resolve) => (close = resolve)));
    await renderReady();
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
    sendDesign.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    await renderReady();
    fireEvent.click(button());
    await vi.waitFor(() => expect(recoverStaleBundle).toHaveBeenCalledTimes(1));
    expect(messages()).toEqual(['Something went wrong. Try again.']);
  });

  it('waits while a proposed design covers the open one', async () => {
    useDesignPreviewStore.setState({ session: {} as DesignPreviewSession });
    render(<SendToComputerButton />);
    await settle();
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute('title');
  });
});
