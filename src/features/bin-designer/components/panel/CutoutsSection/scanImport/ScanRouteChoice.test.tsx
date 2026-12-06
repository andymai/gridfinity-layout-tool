import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ScanRouteChoice } from './ScanRouteChoice';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const serverUpload = vi.hoisted(() => ({ current: false }));
vi.mock('@/shared/scanReview/useServerTraceWake', () => ({
  useServerTraceUpload: () => serverUpload.current,
}));

describe('ScanRouteChoice', () => {
  it('offers the phone and this computer as two buttons', () => {
    const onPhone = vi.fn();
    const onComputer = vi.fn();
    render(<ScanRouteChoice onPhone={onPhone} onComputer={onComputer} />);

    fireEvent.click(screen.getByRole('button', { name: /scanImport\.routePhone/ }));
    expect(onPhone).toHaveBeenCalledOnce();
    expect(onComputer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /traceView\.open/ }));
    expect(onComputer).toHaveBeenCalledOnce();
  });

  it('says where each photo stays', () => {
    serverUpload.current = false;
    render(<ScanRouteChoice onPhone={vi.fn()} onComputer={vi.fn()} />);
    expect(screen.getByText('binDesigner.cutouts.scanImport.routePhoneHelp')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.traceView.openHelp')).toBeInTheDocument();
  });

  it('says that the photo goes to the server for a reader who always sends it', () => {
    serverUpload.current = true;
    render(<ScanRouteChoice onPhone={vi.fn()} onComputer={vi.fn()} />);
    expect(screen.getByText('scan.capture.privacyServer')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.traceView.openHelp')).toBeNull();
    serverUpload.current = false;
  });
});
