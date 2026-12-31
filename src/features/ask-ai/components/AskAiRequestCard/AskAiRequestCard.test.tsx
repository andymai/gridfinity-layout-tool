import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReaderRequest } from '@/agent/client/session';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { layerId, layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { KEEP_IN_VIEW } from '../../hooks/useChatScroll';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useReadsAnswers } from '../../store/readsAnswers';
import * as changeOutcomes from '../../utils/changeOutcomes';
import { AskAiRequestCard } from './AskAiRequestCard';
import { PROPOSE_APPEARANCE_CHANGES } from '@/agent/contract';
import { useSettingsStore } from '@/core/store';
import { setAppearancePreview } from '@/shared/hooks/appearancePreview';
import {
  prepareAppearanceCall,
  showAppearancePreview,
} from '@/features/ask-ai/utils/appearanceCalls';

const request = (calls: ReaderRequest['calls']): ReaderRequest => ({
  pending: {},
  messages: [],
  calls,
  state: 'asking',
});

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  sessionStorage.clear();
  useAskAiPrefs.setState({ readsAlways: false, readsChat: false, appliedOnce: false });
  useReadsAnswers.setState({ answers: {} });
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
});

describe('AskAiRequestCard', () => {
  it('shows what a read shares and asks to allow it', () => {
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'r',
            title: 'Your layout “Desk”',
            preview: 'Layout "Desk".',
            data: {},
            unavailable: false,
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByText('Ask AI wants to read your saved data')).toBeInTheDocument();
    expect(screen.getByText('Layout "Desk".')).toBeInTheDocument();
    // The card names one item, and an allow covers each later read too.
    expect(
      screen.getByText(/Your permission also covers your other layouts, designs and settings/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onAnswer).toHaveBeenCalledWith({ reads: false });
  });

  it('counts a change card that is on screen, and not a read or an answered change', () => {
    const shown = vi.spyOn(changeOutcomes, 'changeShown').mockReturnValue();
    const call = { title: 'x', preview: null, data: null, unavailable: false };
    render(
      <AskAiRequestCard
        request={request([
          { ...call, id: 'read' },
          { ...call, id: 'refused', kind: 'change', settled: { outcome: 'refused' } },
          { ...call, id: 'change', kind: 'change' },
          { ...call, id: 'blocked', kind: 'change', unavailable: true },
        ])}
        onAnswer={vi.fn()}
      />
    );
    expect(shown.mock.calls).toEqual([['change'], ['blocked']]);
    shown.mockRestore();
  });

  it('leaves out a call that this version of the app does not know', () => {
    const call = { title: 'Your layout', preview: 'Layout', data: {}, unavailable: false };
    render(
      <AskAiRequestCard
        request={request([
          { ...call, id: 'read' },
          { ...call, id: 'new', title: 'A newer read', unavailable: true, outdated: true },
        ])}
        onAnswer={vi.fn()}
      />
    );
    expect(screen.getByText('Your layout')).toBeInTheDocument();
    expect(screen.queryByText('A newer read')).toBeNull();
  });

  it('shows the picture that a read shares, beside its text', () => {
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'p',
            title: 'A picture of the 3D preview of “Tray”',
            preview: 'The picture shows the 3D preview.',
            data: {},
            unavailable: false,
            picture: '/9j/AAAA',
          },
        ])}
        onAnswer={vi.fn()}
      />
    );
    const picture = screen.getByRole('img', { name: 'A picture of the 3D preview of “Tray”' });
    expect(picture).toHaveAttribute('src', 'data:image/jpeg;base64,/9j/AAAA');
    expect(picture.closest('details')).not.toBeNull();
    expect(picture).toHaveAttribute('draggable', 'false');
    expect(screen.getByText('The picture shows the 3D preview.')).toBeInTheDocument();
  });

  it('reads without a card for the rest of the chat, or always, as the reader chose', () => {
    const read = request([
      { id: 'r', title: 'Your layout “Desk”', preview: 'Layout.', data: {}, unavailable: false },
    ]);
    const first = vi.fn();
    const { unmount } = render(<AskAiRequestCard request={read} onAnswer={first} />);
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this chat' }));
    expect(first).toHaveBeenCalledWith({ reads: true });
    expect(useAskAiPrefs.getState().readsChat).toBe(true);
    unmount();
    const next = vi.fn();
    const { container, unmount: unmountNext } = render(
      <AskAiRequestCard request={read} onAnswer={next} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith({ reads: true });
    unmountNext();

    useAskAiPrefs.getState().newChat();
    const always = vi.fn();
    const { unmount: unmountAlways } = render(
      <AskAiRequestCard request={read} onAnswer={always} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Always allow' }));
    expect(useAskAiPrefs.getState().readsAlways).toBe(true);
    unmountAlways();
    useAskAiPrefs.getState().newChat();
    const later = vi.fn();
    render(<AskAiRequestCard request={read} onAnswer={later} />);
    expect(later).toHaveBeenCalledWith({ reads: true });
  });

  it('names a read that this browser cannot run when the reader always allows reads', () => {
    useAskAiPrefs.getState().allowReadsAlways();
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          { id: 'r', title: 'Reading your design', preview: null, data: null, unavailable: true },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByText('Reading your design')).toBeInTheDocument();
    expect(screen.getByText('This browser could not read it.')).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onAnswer).toHaveBeenCalledWith({});
  });

  it('names only the read that failed beside an allowed read and a change', () => {
    useAskAiPrefs.getState().allowReadsAlways();
    const read = { preview: null, data: null };
    render(
      <AskAiRequestCard
        request={request([
          { ...read, id: 'a', title: 'Your layout “Desk”', unavailable: false },
          { ...read, id: 'b', title: 'Reading your design', unavailable: true },
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={vi.fn()}
      />
    );
    expect(screen.getByText('Reading your design')).toBeInTheDocument();
    expect(screen.queryByText('Your layout “Desk”')).toBeNull();
    expect(screen.queryByText(/If you allow it/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });

  it('names a failed read beside an allowed one, and Continue still shares the allowed one', () => {
    useAskAiPrefs.getState().allowReadsAlways();
    const onAnswer = vi.fn();
    const read = { preview: null, data: null };
    render(
      <AskAiRequestCard
        request={request([
          { ...read, id: 'a', title: 'Your layout “Desk”', unavailable: false },
          { ...read, id: 'b', title: 'Reading your design', unavailable: true },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByText('Reading your design')).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onAnswer).toHaveBeenCalledWith({ reads: true });
  });

  it('answers allowed reads and shows only Apply once a loading card starts to ask', () => {
    useAskAiPrefs.getState().allowReadsForChat();
    const loading: ReaderRequest = { pending: {}, messages: [], calls: [], state: 'loading' };
    const read = {
      id: 'r',
      title: 'Your layout “Desk”',
      preview: 'Layout.',
      data: {},
      unavailable: false,
    };
    const silent = vi.fn();
    const { rerender, container } = render(
      <AskAiRequestCard request={loading} onAnswer={silent} />
    );
    rerender(<AskAiRequestCard request={request([read])} onAnswer={silent} />);
    expect(container).toBeEmptyDOMElement();
    expect(silent).toHaveBeenCalledWith({ reads: true });

    const mixed = vi.fn();
    const view = render(<AskAiRequestCard request={loading} onAnswer={mixed} />);
    view.rerender(
      <AskAiRequestCard
        request={request([
          read,
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={mixed}
      />
    );
    expect(screen.queryByRole('button', { name: 'Allow for this chat' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(mixed).toHaveBeenCalledWith({ reads: true, changes: true });
  });

  it('shows only the change when the reads are allowed already, and shares them with Apply', () => {
    useAskAiPrefs.getState().allowReadsForChat();
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'r',
            title: 'Your layout “Desk”',
            preview: 'Layout.',
            data: {},
            unavailable: false,
          },
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.queryByText('Your layout “Desk”')).not.toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onAnswer).toHaveBeenCalledWith({ reads: true, changes: true });
  });

  it('lists baseplate changes by kind, and applies them only on the baseplate page', () => {
    const plate = request([
      {
        id: 'b',
        kind: 'change',
        title: 'Add magnets',
        preview: null,
        data: {
          tool: 'baseplate',
          input: {},
          layoutId: 'desk',
          changes: [
            { path: 'magnetHoles', from: false, to: true },
            { path: 'paddingLeft', from: 0, to: 5 },
          ],
          params: {},
        },
        unavailable: false,
      },
    ]);
    const onAnswer = vi.fn();
    const { unmount } = render(
      <AskAiRequestCard request={plate} onAnswer={onAnswer} toolMode="baseplate" />
    );
    expect(screen.getByText('Magnets')).toBeInTheDocument();
    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(screen.getByText('Padding')).toBeInTheDocument();
    expect(
      screen.getByText('The baseplate shows these changes until you choose.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onAnswer).toHaveBeenCalledWith({ changes: true });
    unmount();
    render(<AskAiRequestCard request={plate} onAnswer={vi.fn()} toolMode="layout" />);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(
      screen.getByText(
        'These changes are for the baseplate page. Switch to Baseplate to apply them.'
      )
    ).toBeInTheDocument();
  });

  it('links a baseplate setting to its control only on the page of its own layout', () => {
    const plate = request([
      {
        id: 'b',
        kind: 'change',
        title: 'Add magnets',
        preview: null,
        data: {
          tool: 'baseplate',
          input: {},
          layoutId: 'desk',
          changes: [{ path: 'magnetHoles', from: false, to: true }],
          params: {},
        },
        unavailable: false,
      },
    ]);
    const links = {
      showMe: { showMe: (label: string) => label === 'Magnet holes', title: 'Show this control' },
      onShowMe: vi.fn(),
    };
    const card = (mode: 'baseplate' | 'layout') => (
      <AskAiRequestCard request={plate} onAnswer={vi.fn()} toolMode={mode} links={links} />
    );
    const linked = (): HTMLElement | null => screen.queryByRole('button', { name: /Magnet holes/ });
    const { rerender } = render(card('baseplate'));
    expect(linked()).toBeInTheDocument();
    rerender(card('layout'));
    expect(linked()).not.toBeInTheDocument();
    act(() => useLayoutStore.setState({ activeLayoutId: layoutId('shed') }));
    rerender(card('baseplate'));
    expect(linked()).not.toBeInTheDocument();
  });

  it('lists design changes by designer page, and applies them only in the bin designer', () => {
    const design = request([
      {
        id: 'd',
        kind: 'change',
        title: 'Make it taller',
        preview: null,
        data: {
          tool: 'design',
          input: {},
          target: 'open',
          designId: 'd1',
          name: null,
          changes: [{ path: 'height', from: 3, to: 6 }],
          plan: null,
        },
        unavailable: false,
      },
    ]);
    const onAnswer = vi.fn();
    const { unmount } = render(
      <AskAiRequestCard request={design} onAnswer={onAnswer} toolMode="designer" />
    );
    expect(screen.getByText('Shape')).toBeInTheDocument();
    expect(screen.getByText('Height')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onAnswer).toHaveBeenCalledWith({ changes: true });
    unmount();
    render(<AskAiRequestCard request={design} onAnswer={vi.fn()} toolMode="layout" />);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(
      screen.getByText('These changes are for the bin designer. Switch to Bins to apply them.')
    ).toBeInTheDocument();
  });

  it('offers a new design or a change to the open design, and one Apply for the open design', () => {
    const plan = { resize: 2, locked: 0, unlink: 0, variantBins: 0, collab: false };
    const tray = (into: object | undefined) =>
      request([
        {
          id: 'd',
          kind: 'change',
          title: 'A silverware tray',
          preview: null,
          data: {
            tool: 'design',
            input: {},
            target: 'new',
            designId: null,
            name: 'Silverware tray',
            changes: [{ path: 'width', from: 1, to: 3 }],
            plan: null,
            ...(into ? { into } : {}),
          },
          unavailable: false,
        },
      ]);
    const onAnswer = vi.fn();
    const { unmount } = render(
      <AskAiRequestCard
        request={tray({ designId: 'd1', session: 1, name: 'Screw bin', plan })}
        onAnswer={onAnswer}
        toolMode="designer"
      />
    );
    expect(
      screen.getByText(
        'Or change “Screw bin”: it takes these settings and pockets in place of its own.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Placed bins linked to “Screw bin”')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(screen.getByText(/until you press one of the two buttons/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change this design' }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: 'alternative' });
    fireEvent.click(screen.getByRole('button', { name: 'Make a new design' }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: true });
    fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: false });
    unmount();

    render(<AskAiRequestCard request={tray(undefined)} onAnswer={vi.fn()} toolMode="designer" />);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Change this design' })).not.toBeInTheDocument();
  });

  it('applies appearance changes from any tool, with the rows of Settings', () => {
    useSettingsStore.getState().updateSetting('theme', 'dark');
    const look = request([
      prepareAppearanceCall({
        id: 'toolu_a',
        name: PROPOSE_APPEARANCE_CHANGES,
        input: { summary: 'Use the light theme', set: [{ path: 'theme', value: 'light' }] },
      }),
    ]);
    for (const toolMode of ['layout', 'designer', 'baseplate'] as const) {
      const onAnswer = vi.fn();
      const { unmount } = render(
        <AskAiRequestCard request={look} onAnswer={onAnswer} toolMode={toolMode} />
      );
      expect(screen.getByText('Use the light theme')).toBeInTheDocument();
      expect(screen.getByText('Appearance')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      expect(onAnswer).toHaveBeenCalledWith({ changes: true });
      unmount();
    }
    useSettingsStore.getState().resetSettingKeys(['theme']);
  });

  it('applies a rename from any tool, with the kind and both names', () => {
    const rename = request([
      {
        id: 'toolu_r',
        kind: 'change',
        title: 'Rename to “Vice Grips 5”',
        preview: null,
        data: {
          tool: 'rename',
          input: {},
          renames: [{ kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' }],
        },
        unavailable: false,
      },
    ]);
    for (const toolMode of ['layout', 'designer', 'baseplate'] as const) {
      const onAnswer = vi.fn();
      const { unmount } = render(
        <AskAiRequestCard request={rename} onAnswer={onAnswer} toolMode={toolMode} />
      );
      expect(screen.getByText('Rename to “Vice Grips 5”')).toBeInTheDocument();
      expect(screen.getByText('Bin design')).toBeInTheDocument();
      expect(screen.getByText('Vice Grips')).toBeInTheDocument();
      expect(screen.queryByText(/Switch to/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      expect(onAnswer).toHaveBeenCalledWith({ changes: true });
      unmount();
    }
  });

  it.each(['layout', 'designer', 'baseplate'] as const)(
    'applies each action on a saved item from the %s tool, and names Undo only for a baseplate',
    (toolMode) => {
      const undoNotes = (action: string, kind: string, appliedOnce: boolean): number => {
        useAskAiPrefs.setState({ appliedOnce });
        const onAnswer = vi.fn();
        const call = {
          id: 'm',
          kind: 'change' as const,
          title: 'Item',
          preview: null,
          data: { tool: 'items', input: {}, plan: { action, kind }, shared: false, stashed: 0 },
          unavailable: false,
        };
        const { unmount } = render(
          <AskAiRequestCard request={request([call])} onAnswer={onAnswer} toolMode={toolMode} />
        );
        const notes = screen.queryAllByText(/undo/i).length;
        fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
        expect(onAnswer).toHaveBeenCalledWith({ changes: true });
        unmount();
        return notes;
      };
      for (const appliedOnce of [false, true]) {
        expect(undoNotes('new', 'layout', appliedOnce)).toBe(0);
        expect(undoNotes('duplicate', 'design', appliedOnce)).toBe(0);
        expect(undoNotes('open', 'design', appliedOnce)).toBe(0);
      }
      expect(undoNotes('open', 'baseplate', false)).toBeGreaterThan(0);
    }
  );

  it('opens the export window from the bin designer only, with no Apply or Undo words', () => {
    const exported = request([
      {
        id: 'toolu_e',
        kind: 'change',
        title: 'Export Screw bin',
        preview: null,
        data: {
          tool: 'export',
          input: {},
          designId: 'd1',
          session: 1,
          export: { kind: 'design', name: 'Screw bin', format: 'stl', split: null },
        },
        unavailable: false,
      },
    ]);
    const onAnswer = vi.fn();
    const { unmount } = render(
      <AskAiRequestCard request={exported} onAnswer={onAnswer} toolMode="designer" />
    );
    expect(screen.getByText('Export Screw bin')).toBeInTheDocument();
    expect(screen.getByText('Export')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing changes until you press Apply/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(useAskAiDecisions.getState().decisions.toolu_e).toMatchObject({
      outcome: 'declined',
      tool: 'export',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open the export window' }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: true });
    unmount();

    render(<AskAiRequestCard request={exported} onAnswer={vi.fn()} toolMode="layout" />);
    expect(screen.getByText(/The export window is in the bin designer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the export window' })).toBeDisabled();
  });

  it('opens the Copy settings window from the bin designer only', () => {
    const copied = request([
      {
        id: 'toolu_c',
        kind: 'change',
        title: 'Copy settings from Whisks',
        preview: null,
        data: {
          tool: 'copySettings',
          input: { toIds: ['tea'] },
          copy: {
            fromId: 'whisks',
            name: 'Whisks',
            toIds: ['tea'],
            settings: ['scoop'],
            designs: 1,
            skips: 0,
          },
          labels: ['binDesigner.fingerScoop'],
        },
        unavailable: false,
      },
    ]);
    const onAnswer = vi.fn();
    const { unmount } = render(
      <AskAiRequestCard request={copied} onAnswer={onAnswer} toolMode="designer" />
    );
    expect(screen.getByText('Copy settings from Whisks')).toBeInTheDocument();
    expect(screen.getByText('Copy settings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(useAskAiDecisions.getState().decisions.toolu_c).toMatchObject({
      outcome: 'declined',
      tool: 'export',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open the copy window' }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: true });
    unmount();

    render(<AskAiRequestCard request={copied} onAnswer={vi.fn()} toolMode="layout" />);
    expect(screen.getByText(/The copy window is in the bin designer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the copy window' })).toBeDisabled();
  });

  it("opens a layout's or a baseplate's export window from that tool only", () => {
    const exportOf = (kind: 'layout' | 'baseplate') =>
      request([
        {
          id: `toolu_${kind}`,
          kind: 'change',
          title: `Export the ${kind}`,
          preview: null,
          data: {
            tool: 'export',
            input: { kind },
            designId: null,
            session: null,
            layoutId: 'desk',
            export: { kind, name: 'Kitchen', format: 'stl', split: null },
          },
          unavailable: false,
        },
      ]);
    const open = (): HTMLElement => screen.getByRole('button', { name: 'Open the export window' });
    const { unmount } = render(
      <AskAiRequestCard request={exportOf('layout')} onAnswer={vi.fn()} toolMode="layout" />
    );
    expect(open()).toBeEnabled();
    expect(screen.queryByText(/export window of the layout/)).not.toBeInTheDocument();
    unmount();
    const { unmount: away } = render(
      <AskAiRequestCard request={exportOf('layout')} onAnswer={vi.fn()} toolMode="designer" />
    );
    expect(
      screen.getByText(/The export window of the layout is in the layout editor/)
    ).toBeInTheDocument();
    expect(open()).toBeDisabled();
    away();
    render(
      <AskAiRequestCard request={exportOf('baseplate')} onAnswer={vi.fn()} toolMode="layout" />
    );
    expect(
      screen.getByText(/The export window of the baseplate is on the baseplate page/)
    ).toBeInTheDocument();
    expect(open()).toBeDisabled();
  });

  it('says what Apply does on the first change card, until the first Apply', () => {
    const change = request([
      {
        id: 'c',
        kind: 'change',
        title: 'Add a bin',
        preview: null,
        data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
        unavailable: false,
      },
    ]);
    const { unmount } = render(<AskAiRequestCard request={change} onAnswer={vi.fn()} />);
    expect(
      screen.getByText('Nothing changes until you press Apply. One Undo reverts it.')
    ).toBeInTheDocument();
    expect(screen.queryByText('One Undo reverts all of it.')).not.toBeInTheDocument();
    unmount();
    useAskAiPrefs.getState().markApplied();
    render(<AskAiRequestCard request={change} onAnswer={vi.fn()} />);
    expect(screen.queryByText(/Nothing changes until/)).not.toBeInTheDocument();
    expect(screen.getByText('One Undo reverts all of it.')).toBeInTheDocument();
  });

  it('takes the missing designs from any tool, and promises no full Undo for them', () => {
    const designs = [{ width: 2, depth: 3, height: 6, bins: 3 }];
    const change = request([
      {
        id: 'c',
        kind: 'change',
        title: 'Create the missing designs',
        preview: null,
        data: { tool: 'binDesigns', input: {}, layoutId: 'desk', designs, left: 0 },
        unavailable: false,
      },
    ]);
    const { unmount } = render(
      <AskAiRequestCard request={change} onAnswer={vi.fn()} toolMode="designer" />
    );
    expect(screen.getByText('2×3×6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    expect(screen.getByText(/The designs stay in your library/)).toBeInTheDocument();
    expect(screen.queryByText(/One Undo/)).toBeNull();
    unmount();
    useAskAiPrefs.getState().markApplied();
    useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
    render(<AskAiRequestCard request={change} onAnswer={vi.fn()} toolMode="layout" />);
    expect(screen.queryByText(/One Undo/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('sends a report from any tool, and names no Apply and no Undo', () => {
    const onAnswer = vi.fn();
    const text = 'The export has no bins.';
    const card = request([
      {
        id: 'r',
        kind: 'change',
        title: 'Tell the developers about a problem',
        preview: null,
        data: { tool: 'report', kind: 'problem', text },
        unavailable: false,
      },
    ]);
    render(<AskAiRequestCard request={card} onAnswer={onAnswer} toolMode="designer" />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/Undo/)).toBeNull();
    expect(screen.queryByText('Proposed change')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: true });
    fireEvent.click(screen.getByRole('button', { name: "Don't send" }));
    expect(onAnswer).toHaveBeenLastCalledWith({ changes: false });
    expect(useAskAiDecisions.getState().decisions.r).toEqual({
      outcome: 'declined',
      summary: text,
      tool: 'report',
    });
  });

  it('says when a change no longer fits, from the layout as it is now', () => {
    const onAnswer = vi.fn();
    const input = {
      summary: 'Add a bin',
      ops: [{ op: 'addBin', layer: { id: 'nope' }, x: 0, y: 0, width: 1, depth: 1, height: 3 }],
    };
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByRole('group', { name: 'Add a bin' })).toHaveTextContent('Proposed change');
    expect(screen.getByRole('status')).toHaveTextContent('These changes do not fit the layout now');
    expect(screen.queryByText('1 × 1 × 3u')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onAnswer).toHaveBeenCalledWith({ changes: true });
  });

  it('shows the map first, then the set grouped by kind with no places, and one Undo for all', () => {
    const add = (label: string) => ({
      op: 'addBin',
      layer: { id: 'layer1' },
      x: 0,
      y: 0,
      width: 2,
      depth: 2,
      height: 6,
      label,
    });
    const input = { summary: 'Spices', ops: [add('Paprika'), { ...add('Cumin'), x: 2 }] };
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'c',
            kind: 'change',
            title: 'Spice drawer',
            preview: null,
            data: { input, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={vi.fn()}
      />
    );
    const card = screen.getByRole('group', { name: 'Spice drawer' });
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    expect(card).toHaveTextContent('2 bins 2 × 2 × 6u');
    expect(card).toHaveTextContent('Paprika, Cumin');
    expect(card).not.toHaveTextContent(/at \d/);
    expect(card).toHaveTextContent('New');
    expect(card).not.toHaveTextContent('Already there');
    expect(card).toHaveTextContent('Nothing changes until you press Apply.');
  });

  it('asks the chat to keep it whole in view, only while it asks', () => {
    const read = request([
      { id: 'r', title: 'Your layout “Desk”', preview: 'Layout.', data: {}, unavailable: false },
    ]);
    const { container, rerender } = render(<AskAiRequestCard request={read} onAnswer={vi.fn()} />);
    expect(container.querySelector(`[${KEEP_IN_VIEW}]`)).toBe(
      screen.getByRole('group', { name: 'Ask AI wants to read your saved data' })
    );
    rerender(<AskAiRequestCard request={{ ...read, state: 'sending' }} onAnswer={vi.fn()} />);
    expect(container.querySelector(`[${KEEP_IN_VIEW}]`)).toBeNull();
  });

  it("remembers Don't apply, so the card leaves a Not applied row", () => {
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
    expect(onAnswer).toHaveBeenCalledWith({ changes: false });
    expect(useAskAiDecisions.getState().decisions.c).toEqual({
      outcome: 'declined',
      summary: 'Add a bin',
    });
  });

  it('applies a layout change only in the layout editor', () => {
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={vi.fn()}
        toolMode="designer"
      />
    );
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(
      screen.getByText('These changes are for the layout editor. Switch to Layout to apply them.')
    ).toBeInTheDocument();
  });

  it('says that the grid shows a layout change, in the layout editor and only while the card asks', () => {
    const line = 'The grid shows these changes until you choose.';
    const addBin: ReaderRequest['calls'][number] = {
      id: 'c',
      kind: 'change',
      title: 'Add a bin',
      preview: null,
      data: {
        input: {
          summary: 'Add a bin',
          ops: [
            { op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 },
          ],
        },
        layoutId: 'desk',
      },
      unavailable: false,
    };
    useSelectionStore.setState({ activeLayerId: layerId('layer1') });
    const { rerender } = render(
      <AskAiRequestCard request={request([addBin])} onAnswer={vi.fn()} toolMode="layout" />
    );
    expect(screen.getByText(line)).toBeInTheDocument();
    rerender(
      <AskAiRequestCard
        request={{ ...request([addBin]), state: 'sending' }}
        onAnswer={vi.fn()}
        toolMode="layout"
      />
    );
    expect(screen.queryByText(line)).toBeNull();
    rerender(
      <AskAiRequestCard request={request([addBin])} onAnswer={vi.fn()} toolMode="designer" />
    );
    expect(screen.queryByText(line)).toBeNull();
  });

  describe('the line about the preview', () => {
    const BEHIND = 'Close Ask AI to see these changes.';
    const AFTER_APPLY = 'A new layer shows only after you apply the change.';
    const bin = { op: 'addBin', x: 0, y: 0, width: 1, depth: 1, height: 3 };
    const layoutChange = (...ops: object[]): ReaderRequest =>
      request([
        {
          id: 'c',
          kind: 'change',
          title: 'Add a bin',
          preview: null,
          data: { input: { summary: 'Add a bin', ops }, layoutId: 'desk' },
          unavailable: false,
        },
      ]);

    beforeEach(() => {
      useSelectionStore.setState({ activeLayerId: layerId('layer1') });
    });

    it.each([
      {
        name: 'the open layer',
        ops: [{ ...bin, layer: { id: 'layer1' } }],
        active: 'layer1',
        beside: 'The grid shows these changes until you choose.',
        behind: BEHIND,
      },
      {
        name: 'another layer',
        ops: [{ ...bin, layer: { id: 'layer1' } }],
        active: 'layer2',
        beside: 'The grid shows these changes one layer at a time. Switch layers to see them all.',
        behind:
          'Close Ask AI to see these changes, one layer at a time. Switch layers to see them all.',
      },
      {
        name: 'a new layer',
        ops: [
          { op: 'addLayer', ref: 'top' },
          { ...bin, layer: { ref: 'top' } },
        ],
        active: 'layer1',
        beside:
          'The grid shows the changes of one layer at a time. It shows a new layer only after you apply the change.',
        behind: AFTER_APPLY,
      },
      {
        name: 'a new layer and an open one',
        ops: [
          { ...bin, layer: { id: 'layer1' } },
          { op: 'addLayer', ref: 'top' },
          { ...bin, layer: { ref: 'top' } },
        ],
        active: 'layer1',
        beside:
          'The grid shows the changes of one layer at a time. It shows a new layer only after you apply the change.',
        behind: `${BEHIND} ${AFTER_APPLY}`,
      },
    ])(
      'tells where a layout change on $name shows, beside the chat and behind it',
      ({ ops, active, beside, behind }) => {
        useSelectionStore.setState({ activeLayerId: layerId(active) });
        const card = layoutChange(...ops);
        const { rerender } = render(<AskAiRequestCard request={card} onAnswer={vi.fn()} />);
        expect(screen.getByText(beside)).toBeInTheDocument();
        expect(screen.queryByText(/Close Ask AI/)).toBeNull();
        rerender(<AskAiRequestCard request={card} onAnswer={vi.fn()} coversTool />);
        expect(screen.getByText(behind)).toBeInTheDocument();
        expect(screen.queryByText(/The grid shows/)).toBeNull();
      }
    );

    it('tells where an appearance change shows, beside the chat and behind it', () => {
      useSettingsStore.getState().updateSetting('theme', 'dark');
      const call = prepareAppearanceCall({
        id: 'toolu_a',
        name: PROPOSE_APPEARANCE_CHANGES,
        input: { summary: 'Use the light theme', set: [{ path: 'theme', value: 'light' }] },
      });
      act(() => showAppearancePreview(call));
      try {
        const card = request([call]);
        const { rerender } = render(<AskAiRequestCard request={card} onAnswer={vi.fn()} />);
        const beside = 'The app shows these changes until you choose.';
        expect(screen.getByText(beside)).toBeInTheDocument();
        expect(screen.queryByText(BEHIND)).toBeNull();
        rerender(<AskAiRequestCard request={card} onAnswer={vi.fn()} coversTool />);
        expect(screen.getByText(BEHIND)).toBeInTheDocument();
        expect(screen.queryByText(beside)).toBeNull();
      } finally {
        act(() => setAppearancePreview(null));
        useSettingsStore.getState().resetSettingKeys(['theme']);
      }
    });
  });

  it('waits for the layout that the changes are for before Apply', () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
            unavailable: false,
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByText(/These changes are for another layout/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    act(() => useLayoutStore.setState({ activeLayoutId: layoutId('desk') }));
    expect(screen.queryByText(/These changes are for another layout/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onAnswer).toHaveBeenCalledWith({ changes: true });
  });

  it('leaves out a change that went back at once, and asks only about the reads', () => {
    const onAnswer = vi.fn();
    render(
      <AskAiRequestCard
        request={request([
          {
            id: 'r',
            title: 'Your layout “Desk”',
            preview: 'Layout.',
            data: {},
            unavailable: false,
          },
          {
            id: 'c',
            kind: 'change',
            title: 'Add a bin',
            preview: null,
            data: null,
            unavailable: false,
            settled: { outcome: 'refused', change: null, reason: 'One set.' },
          },
        ])}
        onAnswer={onAnswer}
      />
    );
    expect(screen.getByText('Ask AI wants to read your saved data')).toBeInTheDocument();
    expect(screen.queryByText('Add a bin')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this chat' }));
    expect(onAnswer).toHaveBeenCalledWith({ reads: true });
  });

  describe('a read that the app answered at once', () => {
    const trace = {
      id: 'p',
      title: 'The tools in your photo (2)',
      preview: 'A trace.',
      data: {},
      unavailable: false,
      settled: {},
    };

    it('shows no card while the answer goes back', () => {
      const onAnswer = vi.fn();
      const asking = request([trace]);
      const { container, rerender } = render(
        <AskAiRequestCard request={asking} onAnswer={onAnswer} />
      );
      expect(container).toBeEmptyDOMElement();
      rerender(<AskAiRequestCard request={{ ...asking, state: 'sending' }} onAnswer={onAnswer} />);
      expect(container).toBeEmptyDOMElement();
      expect(onAnswer).not.toHaveBeenCalled();
    });

    it('is not in the list that the reader allows', () => {
      render(
        <AskAiRequestCard
          request={request([
            trace,
            {
              id: 'r',
              title: 'Your layout “Desk”',
              preview: 'Layout.',
              data: {},
              unavailable: false,
            },
          ])}
          onAnswer={vi.fn()}
        />
      );
      expect(screen.getByText('Your layout “Desk”')).toBeInTheDocument();
      expect(screen.queryByText('The tools in your photo (2)')).not.toBeInTheDocument();
    });
  });

  describe('a request that reads data and proposes changes', () => {
    const mixed = request([
      { id: 'r', title: 'Your layout “Desk”', preview: 'Layout.', data: {}, unavailable: false },
      {
        id: 'c',
        kind: 'change',
        title: 'Add a bin',
        preview: null,
        data: { input: { summary: 'Add a bin', ops: [] }, layoutId: 'desk' },
        unavailable: false,
      },
    ]);

    it('asks about the reads first, and Apply then shares nothing that was not allowed', () => {
      const onAnswer = vi.fn();
      render(<AskAiRequestCard request={mixed} onAnswer={onAnswer} />);
      expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(onAnswer).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      expect(onAnswer).toHaveBeenCalledWith({ reads: false, changes: true });
    });

    it('shares the reads only after Allow', () => {
      const onAnswer = vi.fn();
      render(<AskAiRequestCard request={mixed} onAnswer={onAnswer} />);
      fireEvent.click(screen.getByRole('button', { name: 'Allow for this chat' }));
      fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
      expect(onAnswer).toHaveBeenCalledWith({ reads: true, changes: false });
    });
  });
});
