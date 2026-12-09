import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WhatsNewModal } from './WhatsNewModal';
import { WHATS_NEW_ENTRIES } from '@/features/whats-new/entries';
import { LATEST_ENTRIES } from '@/features/whats-new/latest';
import { DIGEST_MAX } from '@/features/whats-new/digest';
import {
  hasUnseen,
  markAllSeen,
  reloadSeenState,
  shownEntries,
  type WhatsNewEntry,
} from '@/features/whats-new';
import { getSeenState } from '@/features/whats-new/seenState';
import { useSettingsStore } from '@/core/store/settings';
import { useViewStore } from '@/core/store/view';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => key,
  useCurrentLocale: () => 'en' as const,
}));

/**
 * Every test runs on this day unless it sets its own. A fixed day keeps the shown
 * entries and their labels the same whenever the suite runs: Your 2026's button,
 * for one, exists only inside its window.
 */
const TODAY = new Date(2026, 11, 2, 10);

/** What a user sees on `TODAY`: an entry scheduled after it does not exist yet. */
let shown: WhatsNewEntry[] | undefined;
const entries = (): WhatsNewEntry[] => (shown ??= shownEntries(WHATS_NEW_ENTRIES));
// Only a scheduled entry in the latest window can lead the digest on its day,
// as `seenState.test.ts` also reads it.
const SCHEDULED_ID = LATEST_ENTRIES.find((entry) => entry.showFrom !== undefined)?.id;
const SCHEDULED = WHATS_NEW_ENTRIES.find((entry) => entry.id === SCHEDULED_ID);

function onDay(iso: string, dayOffset = 0): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, (day ?? 1) + dayOffset, 9);
}

function open(): void {
  useViewStore.getState().setWhatsNewOpen(true);
}

/** Rewinds the seen marker to `steps` entries back, producing an unseen digest. */
function rewind(steps: number): void {
  localStorage.setItem(
    'gridfinity-whats-new-v1',
    JSON.stringify({ lastSeenId: entries()[steps].id, lastAutoOpenAt: 0 })
  );
  reloadSeenState();
}

/**
 * Puts the newest featured entry inside the digest window. Entries are prepended
 * every release, so a test that assumed the promoted one was still among the
 * newest few would rot the moment enough unflagged entries shipped above it.
 */
function rewindPastFirstFeatured(): void {
  const index = entries().findIndex((entry) => entry.featured === true);
  expect(index).toBeGreaterThanOrEqual(0);
  expect(index).toBeLessThan(DIGEST_MAX);
  // Never fewer than two. `index + 1` is a single entry when the featured one is
  // also the newest — an ordinary thing for a release to do — and a digest of
  // one is a lead card with no list under it, which silently empties what the
  // grouping assertions below are measuring.
  rewind(Math.max(index + 1, 2));
}

/** The lead card is the digest's only article. */
function leadCard(): HTMLElement {
  return screen.getByRole('article');
}

/** Matches a button by the start of its accessible name, which for a row
 *  concatenates the title, the body and the destination label. */
function rowNamed(title: string): { name: (name: string) => boolean } {
  return { name: (name: string) => name.startsWith(title) };
}

describe('WhatsNewModal', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
    resetAllStores();
    localStorage.clear();
    reloadSeenState();
    // An Ask AI entry has its button only while Ask AI shows.
    useAskAiEntry.setState({ ask: vi.fn() });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useAskAiEntry.setState({ ask: null });
  });

  it('renders nothing while closed', () => {
    const { container } = render(<WhatsNewModal />);
    expect(container.firstChild).toBeNull();
  });

  it('leads with a featured entry, not simply the newest one', () => {
    rewindPastFirstFeatured();
    open();
    render(<WhatsNewModal />);

    const card = leadCard();
    const heading = within(card).getByRole('heading', { level: 3 });
    const promoted = entries().find((entry) => entry.title.en === heading.textContent);
    expect(promoted?.featured).toBe(true);
    // A promoted entry keeps its full body; the rows below it are clamped.
    expect(within(card).getByText(promoted?.body?.en ?? '')).toBeInTheDocument();
  });

  it('states each kind once, as a heading, never per row', () => {
    rewindPastFirstFeatured();
    open();
    render(<WhatsNewModal />);

    // The lead card's title plus at least one section heading, so the counts
    // below are measuring a rendered list rather than an empty one.
    expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(1);

    for (const kind of ['new', 'improved', 'fixed'] as const) {
      expect(screen.queryAllByText(`whatsNew.kind.${kind}`).length).toBeLessThanOrEqual(1);
    }
  });

  it('anchors the digest to the running version', () => {
    open();
    render(<WhatsNewModal />);
    expect(screen.getByText('sidebar.version')).toBeInTheDocument();
  });

  it('does not claim missed updates to someone who is caught up', () => {
    markAllSeen();
    open();
    render(<WhatsNewModal />);

    expect(screen.getByText('whatsNew.subtitleRecent')).toBeInTheDocument();
    expect(screen.queryByText('whatsNew.subtitleUnseen')).not.toBeInTheDocument();
  });

  it('clears the unseen badge once opened', () => {
    localStorage.setItem(
      'gridfinity-whats-new-v1',
      JSON.stringify({ lastSeenId: 'an-older-entry', lastAutoOpenAt: 0 })
    );
    reloadSeenState();
    expect(hasUnseen(getSeenState())).toBe(true);
    open();
    render(<WhatsNewModal />);
    expect(hasUnseen(getSeenState())).toBe(false);
  });

  it('keeps the digest on screen after marking it seen', () => {
    open();
    render(<WhatsNewModal />);
    // markAllSeen() empties the unseen list on open; the frozen digest must survive it.
    expect(screen.getByText(entries()[0].title.en)).toBeInTheDocument();
  });

  it('caps a long absence and offers the remainder rather than listing it', async () => {
    const user = userEvent.setup();
    rewind(DIGEST_MAX + 6);
    open();
    render(<WhatsNewModal />);

    // The entry just past the cap is held back, not dropped.
    const heldBack = entries()[DIGEST_MAX + 1];
    expect(screen.queryByText(heldBack.title.en)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /whatsNew.overflow/ }));
    expect(screen.getByText(heldBack.title.en)).toBeInTheDocument();
  });

  it('navigates in-app rather than hard-reloading from the lead card', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    // Restored in afterEach: nothing here auto-restores mocks, and a leaked
    // window.location getter would follow into every later test.
    vi.spyOn(window, 'location', 'get').mockReturnValue(
      Object.assign({}, window.location, { assign })
    );

    rewindPastFirstFeatured();
    open();
    render(<WhatsNewModal />);

    // Scoped to the card: rows below it carry the same destination labels.
    const action = within(leadCard()).getByRole('button');
    await user.click(action);

    // A full reload would drop in-memory UI state; the routing hooks do not.
    expect(assign).not.toHaveBeenCalled();
    expect(useViewStore.getState().whatsNewOpen).toBe(false);
  });

  it('narrows the archive by kind', async () => {
    const user = userEvent.setup();
    open();
    render(<WhatsNewModal />);

    await user.click(screen.getByRole('button', { name: /whatsNew.seeAll/ }));

    const aNewEntry = entries().find((entry) => (entry.kind ?? 'new') === 'new');
    const title = aNewEntry?.title.en ?? '';
    expect(screen.getByText(title)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /whatsNew.kind.fixed/ }));
    expect(screen.queryByText(title)).not.toBeInTheDocument();
  });

  it('keeps archive rows to one line until one is expanded', async () => {
    const user = userEvent.setup();
    open();
    render(<WhatsNewModal />);
    await user.click(screen.getByRole('button', { name: /whatsNew.seeAll/ }));

    const newest = entries()[0];
    expect(screen.queryByText(newest.body?.en ?? '')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', rowNamed(newest.title.en)));
    expect(screen.getByText(newest.body?.en ?? '')).toBeInTheDocument();
  });

  it('reaches a destination from an expanded archive row', async () => {
    const user = userEvent.setup();
    open();
    render(<WhatsNewModal />);
    await user.click(screen.getByRole('button', { name: /whatsNew.seeAll/ }));

    const withAction = entries().find((e) => e.action?.kind === 'openTool' && e.labs === undefined);
    expect(withAction).toBeDefined();
    const title = withAction?.title.en ?? '';

    await user.click(screen.getByRole('button', rowNamed(title)));
    await user.click(screen.getByRole('button', { name: /whatsNew.action.openTool/ }));

    expect(useViewStore.getState().whatsNewOpen).toBe(false);
  });

  it('reopens on the digest rather than resuming the archive', async () => {
    const user = userEvent.setup();
    open();
    const { rerender } = render(<WhatsNewModal />);

    await user.click(screen.getByRole('button', { name: /whatsNew.seeAll/ }));
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'whatsNew.dismiss' }));
    open();
    rerender(<WhatsNewModal />);

    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.getByText('sidebar.version')).toBeInTheDocument();
  });

  describe.runIf(SCHEDULED?.showFrom !== undefined)('an entry scheduled ahead', () => {
    const showFrom = SCHEDULED?.showFrom ?? '';
    const title = SCHEDULED?.title.en ?? '';

    it('is not in the digest or the archive before its day', async () => {
      const user = userEvent.setup();
      vi.setSystemTime(onDay(showFrom, -1));
      open();
      render(<WhatsNewModal />);
      expect(screen.queryByText(title)).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /whatsNew.seeAll/ }));
      expect(screen.queryByText(title)).not.toBeInTheDocument();
    });

    it('leads the digest on its day for a user who was caught up the day before', () => {
      vi.setSystemTime(onDay(showFrom, -1));
      markAllSeen();

      vi.setSystemTime(onDay(showFrom));
      expect(hasUnseen(getSeenState())).toBe(true);
      open();
      render(<WhatsNewModal />);
      expect(within(leadCard()).getByRole('heading', { level: 3 })).toHaveTextContent(title);
    });

    it('joins a digest left open across midnight, and counts as seen', async () => {
      const lastMinute = onDay(showFrom, -1);
      lastMinute.setHours(23, 59, 0);
      vi.useRealTimers();
      vi.useFakeTimers({ now: lastMinute, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      markAllSeen();
      open();
      render(<WhatsNewModal />);
      expect(screen.queryByText(title)).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
      });
      expect(within(leadCard()).getByRole('heading', { level: 3 })).toHaveTextContent(title);
      expect(hasUnseen(getSeenState())).toBe(false);
    });
  });

  it('opts out through the settings store rather than local state', async () => {
    const user = userEvent.setup();
    open();
    render(<WhatsNewModal />);

    expect(useSettingsStore.getState().settings.showUpdateSummaries).toBe(true);
    await user.click(screen.getByLabelText('whatsNew.dontShowAgain'));
    expect(useSettingsStore.getState().settings.showUpdateSummaries).toBe(false);
  });
});
