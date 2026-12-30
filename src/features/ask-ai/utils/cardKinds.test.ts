// @vitest-environment jsdom
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import type { BrowserCall, Exchange, PreparedCall } from '@/agent/client/session';
import { CHANGE_TOOL_NAMES } from '@/agent/contract/toolNames';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { isAppearancePreviewShown, setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../adapter';
import { AskAiPassedChange } from '../components/AskAiPassedChange';
import { AskAiRequestCard } from '../components/AskAiRequestCard';
import { useChatBridge } from '../hooks/useAskAiChat';
import { useChangePreview } from '../hooks/useChangePreview';
import type { AppearanceCallData } from './appearanceCalls';
import type { ChatBridge } from './askAiChat';
import type * as AskAiChat from './askAiChat';
import type { AskAiMode } from './askAiMode';
import type { BaseplateCallData } from './baseplateCalls';
import type { BinDesignsCallData } from './binDesignCalls';
import type { ChangeCallData } from './browserCalls';
import { CARD_KINDS, cardKindOf, passedKindOf } from './cardKinds';
import type { CopySettingsCallData } from './copySettingsCalls';
import type { DeleteCallData } from './deleteCalls';
import type { DesignCallData } from './designCalls';
import type { ExportCallData } from './exportCalls';
import type { ManageCallData } from './manageCalls';
import type { RenameCallData } from './renameCalls';
import type { ReportCallData } from './reportCalls';

const held = vi.hoisted(() => ({ bridge: null as unknown }));
vi.mock('./askAiChat', async (original) => ({
  ...(await original<typeof AskAiChat>()),
  setChatBridge: (bridge: unknown) => {
    held.bridge = bridge;
  },
}));

const TOOLS: readonly AskAiMode[] = ['layout', 'designer', 'baseplate'];

const layoutChange: ChangeCallData = { input: { summary: 'Bins', ops: [] }, layoutId: 'desk' };
const baseplateChange: BaseplateCallData = {
  tool: 'baseplate',
  input: {},
  layoutId: 'desk',
  changes: [{ path: 'magnetHoles', from: false, to: true }],
  params: null,
};
const designChange: DesignCallData = {
  tool: 'design',
  input: {},
  target: 'open',
  designId: 'tray',
  name: null,
  changes: [{ path: 'height', from: 3, to: 6 }],
  plan: null,
};
const appearanceChange: AppearanceCallData = {
  tool: 'appearance',
  input: { summary: 'Light', set: [{ path: 'theme', value: 'light' }] },
  changes: [{ path: 'theme', from: 'dark', to: 'light' }],
};
const rename: RenameCallData = {
  tool: 'rename',
  input: {},
  renames: [{ kind: 'design', id: 'tray', from: 'Tray', to: 'Deep tray' }],
};
const newLayout: ManageCallData = {
  tool: 'items',
  input: {},
  plan: { action: 'new', kind: 'layout', id: null, from: null, name: 'Shed' },
  newName: 'Shed',
  shared: false,
  stashed: 0,
  closing: null,
};
const deletion: DeleteCallData = {
  tool: 'delete',
  input: { action: 'delete' },
  deletes: [{ kind: 'design', id: 'tray', name: 'Tray', size: '2×3×6', modified: 0 }],
};
const newDesigns: BinDesignsCallData = {
  tool: 'binDesigns',
  input: {},
  layoutId: 'desk',
  designs: [{ width: 2, depth: 3, height: 6, bins: 3 }],
  left: 0,
  key: 'plan',
};
const report: ReportCallData = { tool: 'report', kind: 'problem', text: 'It froze.' };
const exportOf = (kind: 'design' | 'layout' | 'baseplate'): ExportCallData => ({
  tool: 'export',
  input: { kind },
  designId: kind === 'design' ? 'tray' : null,
  session: null,
  ...(kind === 'design' ? {} : { layoutId: 'desk' }),
  export: { kind, name: 'Kitchen', format: 'stl', split: null },
});
const settingsCopy: CopySettingsCallData = {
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
  session: null,
  labels: ['binDesigner.fingerScoop'],
};

type Row = readonly [
  card: string,
  tool: string,
  data: unknown,
  appliesIn: readonly AskAiMode[],
  previewsIn: readonly (AskAiMode | 'appearance')[],
  declined: string,
];

const ROWS: readonly Row[] = [
  ['a layout change', 'propose_changes', layoutChange, ['layout'], ['layout'], 'Not applied'],
  [
    'a baseplate change',
    'propose_baseplate_changes',
    baseplateChange,
    ['baseplate'],
    ['baseplate'],
    'Not applied',
  ],
  [
    'a design change',
    'propose_design_changes',
    designChange,
    ['designer'],
    ['designer'],
    'Not applied',
  ],
  [
    'a pocket change',
    'propose_cutout_changes',
    { ...designChange, pockets: true },
    ['designer'],
    ['designer'],
    'Not applied',
  ],
  [
    'an appearance change',
    'propose_appearance_changes',
    appearanceChange,
    TOOLS,
    ['appearance'],
    'Not applied',
  ],
  ['a rename', 'rename_item', rename, TOOLS, [], 'Not applied'],
  ['a new item', 'manage_item', newLayout, TOOLS, [], 'Not applied'],
  ['a delete', 'manage_item', deletion, TOOLS, [], 'Not applied'],
  ['new designs', 'create_bin_designs', newDesigns, TOOLS, [], 'Not applied'],
  ['a report', 'send_report', report, TOOLS, [], 'Not sent'],
  ['a design export', 'open_export', exportOf('design'), ['designer'], [], 'Not opened'],
  ['a layout export', 'open_export', exportOf('layout'), ['layout'], [], 'Not opened'],
  ['a baseplate export', 'open_export', exportOf('baseplate'), ['baseplate'], [], 'Not opened'],
  ['a copy of settings', 'open_copy_settings', settingsCopy, ['designer'], [], 'Not opened'],
];

const cardOf = (data: unknown): PreparedCall => ({
  id: 'toolu_card',
  kind: 'change',
  title: 'The card',
  preview: null,
  data,
  unavailable: false,
});

/** The tools in which the card's first button is on. */
function toolsThatApply(call: PreparedCall): readonly AskAiMode[] {
  return TOOLS.filter((toolMode) => {
    const request = { pending: {}, messages: [], calls: [call], state: 'asking' as const };
    const { unmount } = render(
      createElement(AskAiRequestCard, { request, onAnswer: vi.fn(), toolMode })
    );
    const apply = screen.getByRole<HTMLButtonElement>('button', {
      name: /^(Apply|Send report|Open the (export|copy) window)$/,
    });
    const isOn = !apply.disabled;
    unmount();
    return isOn;
  });
}

function previewsOf(call: PreparedCall): readonly string[] {
  const exchanges = [
    { status: 'asking', request: { pending: {}, messages: [], calls: [call], state: 'asking' } },
  ] as unknown as readonly Exchange[];
  const shown = TOOLS.map((mode) => {
    const preview = vi.fn();
    const adapter: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null, preview };
    const { unmount } = renderHook(() => useChangePreview(exchanges, adapter, mode));
    const isAppearance = isAppearancePreviewShown();
    unmount();
    return [
      ...(preview.mock.calls.length > 0 ? [mode] : []),
      ...(isAppearance ? ['appearance'] : []),
    ];
  });
  return [...new Set(shown.flat())];
}

function declinedLabelOf(call: PreparedCall): string {
  const { unmount } = renderHook(() => useChatBridge());
  const label = (held.bridge as ChatBridge).declinedLabel(call);
  unmount();
  return label;
}

function passedLabelOf(call: BrowserCall, data: unknown): string | null {
  const { unmount } = render(
    createElement(AskAiPassedChange, {
      change: { call, title: 'The card', data },
      toolMode: 'layout',
      onReview: vi.fn(),
    })
  );
  const label = screen.getByRole('region').getAttribute('aria-label');
  unmount();
  return label;
}

beforeEach(() => {
  resetAllStores();
  setAppearancePreview(null);
  useSettingsStore.getState().updateSetting('theme', 'dark');
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
});

describe('the card of each kind of change', () => {
  it.each(ROWS)('%s', (_card, tool, data, appliesIn, previewsIn, declined) => {
    const call = cardOf(data);
    expect(toolsThatApply(call)).toEqual(appliesIn);
    expect(previewsOf(call)).toEqual(previewsIn);
    expect(declinedLabelOf(call)).toBe(declined);
    const asked = { id: call.id, name: tool, input: {} };
    expect(passedLabelOf(asked, data)).toBe(declined);
    expect(passedLabelOf(asked, null)).toBe(declined);
  });

  it('has a row above for every kind and every change tool', () => {
    const kinds = ROWS.map(([, , data]) => cardKindOf({ data }));
    expect(new Set(kinds)).toEqual(new Set(Object.keys(CARD_KINDS)));
    expect(new Set(ROWS.map(([, tool]) => tool))).toEqual(new Set(CHANGE_TOOL_NAMES));
  });

  // A delete is a manage_item call too, and only its data tells it from the other items.
  it.each(ROWS.filter(([card]) => card !== 'a delete'))(
    'finds the kind of %s from the name of its tool alone',
    (_card, name, data) => {
      const call = { id: 'toolu_card', name, input: {} };
      expect(passedKindOf({ call, data: null })).toBe(cardKindOf({ data }));
    }
  );

  it('takes the kind of a delete from its data, before the name of its tool', () => {
    const call = { id: 'toolu_card', name: 'manage_item', input: {} };
    expect(passedKindOf({ call, data: deletion })).toBe('delete');
    expect(passedKindOf({ call, data: null })).toBe('items');
  });

  it('takes a change with no data as a layout change', () => {
    const call = cardOf(null);
    expect(previewsOf(call)).toEqual(['layout']);
    expect(declinedLabelOf(call)).toBe('Not applied');
  });

  it('words a read that the reader declined apart from a change', () => {
    expect(declinedLabelOf({ ...cardOf({}), kind: 'read' })).toBe('Not shared');
    expect(declinedLabelOf({ ...cardOf({}), kind: undefined })).toBe('Not shared');
  });
});
