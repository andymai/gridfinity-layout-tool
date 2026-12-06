import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ScanPhoneRoute } from './ScanPhoneRoute';
import type { ScanSessionState } from './useScanSession';

vi.mock('./ScanQrCode', () => ({
  ScanQrCode: ({ url }: { readonly url: string }) => <div data-testid="qr">{url}</div>,
}));

const WAITING: ScanSessionState = { phase: 'waiting', url: 'https://x.test/scan/t', step: null };

function show(scan: ScanSessionState) {
  const props = {
    onBack: vi.fn(),
    backButtonRef: createRef<HTMLButtonElement>(),
    onDownloadSheet: vi.fn(),
    onDownloadStrips: vi.fn(),
  };
  const view = render(<ScanPhoneRoute scan={scan} {...props} />);
  return {
    ...props,
    show: (next: ScanSessionState) => view.rerender(<ScanPhoneRoute scan={next} {...props} />),
  };
}

const states = (): (string | undefined)[] =>
  screen.getAllByRole('listitem', { hidden: true }).map((item) => item.dataset.state);
// Each spinner is a status too, so the step line goes by its place in the step box.
const stepLine = (): HTMLElement | null => document.querySelector('[data-step] > [role="status"]');

describe('ScanPhoneRoute', () => {
  it('shows the code and the plain wait until the phone opens the link', () => {
    show(WAITING);
    expect(screen.getByTestId('qr')).toHaveTextContent('https://x.test/scan/t');
    expect(screen.getByText('Waiting for your photo…')).toBeInTheDocument();
    expect(stepLine()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show the QR code' })).not.toBeInTheDocument();
  });

  it('follows the phone through each step, with the next one in progress', () => {
    const view = show({ ...WAITING, step: 'opened' });
    expect(states()).toEqual(['done', 'current', 'next', 'next']);
    expect(stepLine()).toHaveTextContent('Take a photo of your tool on the phone.');

    view.show({ ...WAITING, step: 'photo' });
    expect(states()).toEqual(['done', 'done', 'current', 'next']);
    expect(stepLine()).toHaveTextContent('The phone is tracing the photo…');

    view.show({ ...WAITING, step: 'review' });
    expect(states()).toEqual(['done', 'done', 'done', 'current']);
    expect(stepLine()).toHaveTextContent('Check the result on the phone, then send it.');

    view.show({ ...WAITING, step: 'sent' });
    expect(states()).toEqual(['done', 'done', 'done', 'done']);
    expect(stepLine()).toHaveTextContent('Received from the phone.');
  });

  it('goes back to the first step when the phone starts another scan', () => {
    const view = show({ ...WAITING, step: 'sent' });
    view.show({ ...WAITING, step: 'opened' });
    expect(states()).toEqual(['done', 'current', 'next', 'next']);
  });

  it('folds the code away for a connected phone, and brings it back on request', () => {
    const view = show({ ...WAITING, step: 'opened' });
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
    expect(screen.queryByText('Waiting for your photo…')).not.toBeInTheDocument();
    // The printed sheets stay in reach: a maker can want one after the phone is connected.
    fireEvent.click(screen.getByText('Print calibration sheet'));
    fireEvent.click(screen.getByText('Print measuring strips'));
    expect(view.onDownloadSheet).toHaveBeenCalledTimes(1);
    expect(view.onDownloadStrips).toHaveBeenCalledTimes(1);

    const toggle = screen.getByRole('button', { name: 'Show the QR code' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('qr')).toBeInTheDocument();
    const hide = screen.getByRole('button', { name: 'Hide the QR code' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(hide.getAttribute('aria-controls') ?? '')).toContainElement(
      screen.getByTestId('qr')
    );

    fireEvent.click(hide);
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
  });

  it('shows no steps for a session that is gone', () => {
    show({ phase: 'expired', url: null, step: 'photo' });
    expect(
      screen.getByText('This scan link expired. Close and reopen to try again.')
    ).toBeInTheDocument();
    expect(stepLine()).toBeNull();
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
  });

  it('keeps the privacy line and the way back in every state', () => {
    const view = show({ ...WAITING, step: 'review' });
    expect(
      screen.getByText('Only the outline comes to this computer, not the photo.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(view.onBack).toHaveBeenCalledTimes(1);
  });
});
