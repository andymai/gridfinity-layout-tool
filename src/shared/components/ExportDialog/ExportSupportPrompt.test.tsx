import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useSessionStore } from '@/core/sync/session/useSession';
import { needsKofiHelp } from '@/shared/support/kofiHelp';
import { ExportSupportPrompt } from './ExportSupportPrompt';

const app = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({
  useCurrentLocale: () => app.locale,
  useTranslation: () => (key: string, vars?: Record<string, string>) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key,
}));

vi.mock('@/shared/components/ExportDialog/InstallAppOffer', () => ({
  InstallAppOffer: () => <p>install offer</p>,
}));

const trackEvent = vi.fn();
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: (...args: unknown[]) => trackEvent(...args),
}));

describe('ExportSupportPrompt', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    trackEvent.mockClear();
    localStorage.clear();
    app.locale = 'en';
  });

  const exported = (exportCount: number): void =>
    localStorage.setItem('gridfinity-export-support-v1', JSON.stringify({ exportCount }));

  it('confirms the download with the filename', () => {
    render(
      <ExportSupportPrompt fileName="my-bin.stl" onDone={vi.fn()} source="bin_designer_export" />
    );
    expect(screen.getByText(/my-bin\.stl/)).toBeInTheDocument();
  });

  it('opens Ko-fi and tracks the click with the source', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);

    fireEvent.click(screen.getByText('header.supportOnKofi'));

    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'bin_designer_export' });
    expect(openSpy).toHaveBeenCalledWith(
      'https://ko-fi.com/andyaragon',
      '_blank',
      'noopener,noreferrer'
    );
  });

  it('names the exports of this maker, and has no other link', () => {
    exported(7);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);

    expect(screen.getByText('export.support.exports:{"count":7}')).toBeInTheDocument();
    expect(screen.queryByText('common.redditCommunity')).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'header.supportOnKofi',
      'common.done',
    ]);
  });

  it('keeps the count of the export that opened it', () => {
    exported(3);
    const view = (
      <ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="baseplate_export" />
    );
    const { rerender } = render(view);
    exported(4);
    rerender(view);
    expect(screen.getByText('export.support.exports:{"count":3}')).toBeInTheDocument();
  });

  it('puts the install offer below the support ask', () => {
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);

    const kofi = screen.getByText('header.supportOnKofi');
    const install = screen.getByText('install offer');
    expect(kofi.compareDocumentPosition(install) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names monthly support from the 11th export', () => {
    exported(10);
    const { unmount } = render(
      <ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />
    );
    expect(screen.queryByText('export.support.monthly')).toBeNull();
    unmount();

    exported(11);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);
    expect(screen.getByText('export.support.monthly')).toBeInTheDocument();
  });

  it('describes the Ko-fi page in another language, and the header does not repeat it', () => {
    vi.spyOn(window, 'open').mockImplementation(() => null);
    const { unmount } = render(
      <ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />
    );
    expect(screen.queryByText('export.support.pageHelp')).toBeNull();
    unmount();

    app.locale = 'de';
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);
    expect(screen.getByText('export.support.pageHelp')).toBeInTheDocument();
    expect(needsKofiHelp('de')).toBe(true);
    fireEvent.click(screen.getByText('header.supportOnKofi'));
    expect(needsKofiHelp('de')).toBe(false);
  });

  it('shows the next step above the support ask', () => {
    render(
      <ExportSupportPrompt
        fileName="x.stl"
        onDone={vi.fn()}
        source="baseplate_export"
        nextStep={<p>next step</p>}
      />
    );

    const next = screen.getByText('next step');
    const pitch = screen.getByText(/^export\.support\.exports/);
    expect(next.compareDocumentPosition(pitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves out the support ask when it is not due, and keeps Done', () => {
    render(
      <ExportSupportPrompt
        fileName="x.stl"
        onDone={vi.fn()}
        source="baseplate_export"
        nextStep={<p>next step</p>}
        showSupport={false}
      />
    );

    expect(screen.getByText('next step')).toBeInTheDocument();
    expect(screen.queryByText(/^export\.support\.exports/)).not.toBeInTheDocument();
    expect(screen.queryByText('header.supportOnKofi')).not.toBeInTheDocument();
    expect(screen.getByText('install offer')).toBeInTheDocument();
    expect(screen.getByText('common.done')).toBeInTheDocument();
  });

  it('records the ask once with its source and the export count', () => {
    exported(2);
    const { rerender } = render(
      <StrictMode>
        <ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />
      </StrictMode>
    );
    rerender(
      <StrictMode>
        <ExportSupportPrompt fileName="y.stl" onDone={vi.fn()} source="bin_designer_export" />
      </StrictMode>
    );

    const shown = trackEvent.mock.calls.filter(([name]) => name === 'export_support_prompt_shown');
    expect(shown).toEqual([
      ['export_support_prompt_shown', { source: 'bin_designer_export', export_count: 2 }],
    ]);
  });

  it('does not record the ask when it is left out', () => {
    render(
      <ExportSupportPrompt
        fileName="x.stl"
        onDone={vi.fn()}
        source="baseplate_export"
        showSupport={false}
      />
    );

    expect(trackEvent).not.toHaveBeenCalledWith('export_support_prompt_shown', expect.anything());
  });

  it('calls onDone when Done is clicked', () => {
    const onDone = vi.fn();
    render(<ExportSupportPrompt fileName="x.stl" onDone={onDone} source="bin_designer_export" />);

    fireEvent.click(screen.getByText('common.done'));

    expect(onDone).toHaveBeenCalledOnce();
  });
});

describe('ExportSupportPrompt and supporters', () => {
  const supporterRead = (supporter: boolean): ReturnType<typeof vi.fn> => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ supporter }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const signIn = (): void =>
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
    });

  beforeEach(() => {
    trackEvent.mockClear();
    useSessionStore.setState({ status: 'anonymous', user: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks the server nothing for a signed-out maker, and shows the ask at once', () => {
    const fetchMock = supporterRead(true);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);
    expect(screen.getByText('header.supportOnKofi')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves out the ask for a signed-in supporter, records no ask, and keeps Done', async () => {
    signIn();
    const fetchMock = supporterRead(true);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByText('header.supportOnKofi')).toBeNull();
    expect(screen.getByText('common.done')).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalledWith('export_support_prompt_shown', expect.anything());
  });

  it('shows the ask to a signed-in maker who is not a supporter, after the read', async () => {
    signIn();
    supporterRead(false);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);
    expect(screen.queryByText('header.supportOnKofi')).toBeNull();
    expect(await screen.findByText('header.supportOnKofi')).toBeInTheDocument();
    // The effect that records the ask can run after the text is in the page.
    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith('export_support_prompt_shown', {
        source: 'bin_designer_export',
        export_count: 0,
      })
    );
  });
});
