import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import type * as Posthog from '@/shared/analytics/posthog';
import { resetAllStores } from '@/test/testUtils';
import { MobileTitleBar } from './MobileTitleBar';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (original) => ({
  ...(await original<typeof Posthog>()),
  trackEvent,
}));

const sendButton = () => screen.queryByRole('button', { name: 'Send to my computer' });

describe('MobileTitleBar', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('renders app name', () => {
    render(<MobileTitleBar />);
    expect(screen.getByText(/gridfinity layout tool/i)).toBeInTheDocument();
  });

  it('renders the Ko-fi link, and records a click', () => {
    render(<MobileTitleBar />);
    const link = screen.getByRole('link', { name: /tip/i });
    expect(link).toHaveAttribute('href', 'https://ko-fi.com/andyaragon');
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'designer_title_bar' });
  });

  it('renders GitHub link', () => {
    render(<MobileTitleBar />);
    const link = screen.getByRole('link', { name: /github/i });
    expect(link).toHaveAttribute('href', 'https://github.com/andymai/gridfinity-layout-tool');
    expect(sendButton()).not.toBeInTheDocument();
  });

  it('offers to send the design in place of the GitHub link on a phone', () => {
    render(<MobileTitleBar isMobile />);
    expect(sendButton()).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /github/i })).not.toBeInTheDocument();
  });

  it('offers to send only a bin, and keeps the GitHub link for a tool rack', () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    render(<MobileTitleBar isMobile />);
    expect(sendButton()).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /github/i })).toBeInTheDocument();
  });
});
