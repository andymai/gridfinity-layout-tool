import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { layoutRevision } from '@/core/cqrs/changeSet';
import { err, isOk, ok, storageQuotaExceeded } from '@/core/result';
import { useLabsStore, useLayoutStore, useLibraryStore, useSettingsStore } from '@/core/store';
import { layoutId } from '@/core/types';
import type * as Hooks from '@/shared/hooks';
import { encodeChangeLink } from '@/shared/changes/changeLink';
import { settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  checkAskAiAvailability,
  resetAskAiAvailability,
  useAskAiStore,
} from '../../store/askAiStore';
import * as changePreview from '../../utils/changePreview';
import { forgetChangeLinkOpening } from '../../utils/openChangeLink';
import { AskAiChangesLink } from './AskAiChangesLink';

// The recovery guard holds, as after a reload that did not help: the dialog asks for an update.
vi.mock('@/shared/pwa/staleRecovery', () => ({ recoverStaleBundle: () => Promise.resolve(false) }));

const switcher = vi.hoisted(() => ({ switchLayout: vi.fn() }));
vi.mock('@/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof Hooks>()),
  useLayoutSwitcher: () => switcher,
}));

const layout = createTestLayout({ name: 'Desk' });

function openLink(forLayout: string): void {
  const encoded = encodeChangeLink({
    v: 1,
    layoutId: forLayout,
    baseRev: layoutRevision(layout),
    summary: 'Add a bin for M3 screws',
    ops: [
      {
        op: 'addBin',
        layer: { id: layout.layers[0]?.id ?? '' },
        x: 2,
        y: 1,
        width: 1,
        depth: 1,
        height: 3,
        label: 'M3 screws',
      },
    ],
  });
  if (!isOk(encoded)) throw new Error('no link');
  window.history.replaceState(null, '', `/#changes=${encoded.value}`);
}

beforeEach(() => {
  resetAllStores();
  switcher.switchLayout.mockReset();
  // A switch saves the open layout first, so the new one opens a task later.
  switcher.switchLayout.mockImplementation(async (id: string) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    useLayoutStore.setState({ activeLayoutId: layoutId(id) });
    return ok(undefined);
  });
  useLayoutStore.setState({ layout, activeLayoutId: layoutId('desk') });
  useLibraryStore.setState({
    library: {
      ...useLibraryStore.getState().library,
      activeLayoutId: layoutId('desk'),
      entries: [
        {
          id: layoutId('desk'),
          name: 'Desk',
          createdAt: 1,
          modifiedAt: 2,
          preview: {
            drawerWidth: layout.drawer.width,
            drawerDepth: layout.drawer.depth,
            drawerHeight: layout.drawer.height,
            binCount: 0,
            layerCount: 1,
            binMap: [],
          },
        },
      ],
    },
  });
});
afterEach(() => {
  resetAskAiAvailability();
  settleChangeLink();
  forgetChangeLinkOpening();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('AskAiChangesLink', () => {
  it('shows the changes on the open layout and applies them when the reader says so', async () => {
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByText('Add a bin for M3 screws')).toBeInTheDocument();
    expect(screen.getByText('Add “M3 screws”: 1 × 1 at 2, 1, height 3u')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    const before = useLayoutStore.getState().layout.bins.length;
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useLayoutStore.getState().layout.bins).toHaveLength(before + 1);
  });

  it('shows the changes again after a remount, until the reader closes them', async () => {
    openLink('desk');
    const first = render(<AskAiChangesLink />);
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    first.unmount();
    const second = render(<AskAiChangesLink />);
    fireEvent.click(await screen.findByRole('button', { name: "Don't apply" }));
    second.unmount();
    render(<AskAiChangesLink />);
    await act(() => Promise.resolve());
    expect(screen.queryByText('Add a bin for M3 screws')).not.toBeInTheDocument();
  });

  it('tells a browser that cannot inflate the link to update, not that it is damaged', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(
      await screen.findByText(/This browser cannot open links to changes/)
    ).toBeInTheDocument();
  });

  it('opens a link once when the dialog mounts again while it decodes', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
    openLink('desk');
    render(<AskAiChangesLink />).unmount();
    render(<AskAiChangesLink />);
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(switcher.switchLayout).toHaveBeenCalledOnce();
  });

  it('says that the switch failed when the layout is here but would not open', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
    switcher.switchLayout.mockResolvedValue(err(storageQuotaExceeded()));
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByText('Failed to switch layout')).toBeInTheDocument();
    expect(screen.queryByText(/is not in this browser/)).not.toBeInTheDocument();
  });

  it('stops running the set on each edit once the reader closes it', async () => {
    const preview = vi.spyOn(changePreview, 'previewChanges');
    openLink('desk');
    render(<AskAiChangesLink />);
    fireEvent.click(await screen.findByRole('button', { name: "Don't apply" }));
    preview.mockClear();
    act(() => useLayoutStore.setState({ layout: { ...layout, name: 'Desk 2' } }));
    expect(preview).not.toHaveBeenCalled();
    preview.mockRestore();
  });

  it('applies nothing while another layout is open', async () => {
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    act(() => useLayoutStore.setState({ activeLayoutId: layoutId('shop') }));
    expect(screen.getByText(/These changes are for another layout/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it('says when the layout is not in this browser, and changes nothing', async () => {
    openLink('elsewhere');
    render(<AskAiChangesLink />);
    expect(
      await screen.findByText(/The layout that these changes are for is not in this browser/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
  });

  it('keeps a link from a newer app in the address, so a reload after an update opens it', async () => {
    openLink('desk');
    const newer = window.location.hash.replace('#changes=v1.', '#changes=v2.');
    window.history.replaceState(null, '', `/${newer}`);
    render(<AskAiChangesLink />);
    expect(
      await screen.findByText(/These changes need a newer version of the app/)
    ).toBeInTheDocument();
    expect(window.location.hash).toBe(newer);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(window.location.hash).toBe('');
  });

  it('says that a damaged link is damaged', async () => {
    window.history.replaceState(null, '', '/#changes=v1.not!base64');
    render(<AskAiChangesLink />);
    expect(await screen.findByText(/This link to changes is damaged/)).toBeInTheDocument();
  });
});

describe('AskAiChangesLink with Ask AI off in Labs', () => {
  function serverDoor(enabled: boolean): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ enabled, resting: false })))
    );
  }

  it('offers the Labs flag with the door open, and its button turns Ask AI on', async () => {
    serverDoor(true);
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByText('Add a bin for M3 screws')).toBeInTheDocument();
    const turnOn = await screen.findByRole('button', { name: 'Turn on Ask AI' });
    expect(screen.getByText('Ask AI in the app')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    fireEvent.click(turnOn);
    expect(useLabsStore.getState().isFeatureEnabled('ask_ai')).toBe(true);
    expect(useAskAiStore.getState().available).toBe(true);
    // The button that had the focus is gone, so the focus moves to the note and stays in the dialog.
    expect(screen.getByText(/^Ask AI is on\./)).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Turn on Ask AI' })).not.toBeInTheDocument();
  });

  it('turns Show Ask AI on again with the Labs flag, so that its note tells the truth', async () => {
    useSettingsStore.getState().updateSetting('showAskAi', false);
    serverDoor(true);
    openLink('desk');
    render(<AskAiChangesLink />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on Ask AI' }));
    expect(useSettingsStore.getState().settings.showAskAi).toBe(true);
    expect(useAskAiStore.getState().available).toBe(true);
    expect(screen.getByText(/^Ask AI is on\./)).toBeInTheDocument();
  });

  it('offers nothing while the door is closed', async () => {
    serverDoor(false);
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    await act(() => checkAskAiAvailability());
    expect(screen.queryByRole('button', { name: 'Turn on Ask AI' })).not.toBeInTheDocument();
  });

  it('offers nothing when the Labs flag is on already', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    serverDoor(true);
    openLink('desk');
    render(<AskAiChangesLink />);
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    await act(() => checkAskAiAvailability());
    expect(useAskAiStore.getState().available).toBe(true);
    expect(screen.queryByText('Ask AI in the app')).not.toBeInTheDocument();
  });
});
