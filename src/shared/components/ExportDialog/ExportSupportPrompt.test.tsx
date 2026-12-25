import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useSessionStore } from '@/core/sync/session/useSession';
import { ExportSupportPrompt } from './ExportSupportPrompt';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, vars?: Record<string, string>) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key,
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
  });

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

  it('keeps the brand fill under the white Ko-fi label', () => {
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="baseplate_export" />);
    expect(screen.getByRole('button', { name: /ko-?fi/i })).toHaveAttribute('data-brand');
  });

  it('offers a free GitHub-star fallback that tracks the click', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="baseplate_export" />);

    fireEvent.click(screen.getByText('export.support.starGithub'));

    expect(trackEvent).toHaveBeenCalledWith('github_link_clicked', { source: 'baseplate_export' });
    expect(openSpy).toHaveBeenCalledWith(
      'https://github.com/andymai/gridfinity-layout-tool',
      '_blank',
      'noopener,noreferrer'
    );
  });

  it('opens r/gridfinity and tracks the click with the source', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="baseplate_export" />);

    fireEvent.click(screen.getByText('common.redditCommunity'));

    expect(trackEvent).toHaveBeenCalledWith('reddit_link_clicked', { source: 'baseplate_export' });
    expect(openSpy).toHaveBeenCalledWith(
      'https://www.reddit.com/r/gridfinity/',
      '_blank',
      'noopener,noreferrer'
    );
  });

  it('explains the impact of each free action', () => {
    render(<ExportSupportPrompt fileName="x.stl" onDone={vi.fn()} source="bin_designer_export" />);

    expect(screen.getByText('export.support.freeWays')).toBeInTheDocument();
    expect(screen.getByText('export.support.githubImpact')).toBeInTheDocument();
    expect(screen.getByText('export.support.redditImpact')).toBeInTheDocument();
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
    const pitch = screen.getByText('export.support.pitch');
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
    expect(screen.queryByText('export.support.pitch')).not.toBeInTheDocument();
    expect(screen.queryByText('header.supportOnKofi')).not.toBeInTheDocument();
    expect(screen.queryByText('export.support.freeWays')).not.toBeInTheDocument();
    expect(screen.getByText('common.done')).toBeInTheDocument();
  });

  it('records the ask once with its source and the export count', () => {
    localStorage.setItem('gridfinity-export-support-v1', JSON.stringify({ exportCount: 2 }));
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
    expect(screen.queryByText('export.support.freeWays')).toBeNull();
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
