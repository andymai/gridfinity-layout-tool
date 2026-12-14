import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

  it('calls onDone when Done is clicked', () => {
    const onDone = vi.fn();
    render(<ExportSupportPrompt fileName="x.stl" onDone={onDone} source="bin_designer_export" />);

    fireEvent.click(screen.getByText('common.done'));

    expect(onDone).toHaveBeenCalledOnce();
  });
});
