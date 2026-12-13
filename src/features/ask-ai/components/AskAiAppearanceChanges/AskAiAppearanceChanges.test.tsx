import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { PROPOSE_APPEARANCE_CHANGES } from '@/agent/contract';
import { useSettingsStore } from '@/core/store';
import { setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { prepareAppearanceCall, showAppearancePreview } from '../../utils/appearanceCalls';
import { AskAiAppearanceChanges } from './AskAiAppearanceChanges';

const card = (set: readonly { path: string; value: string | number }[]) =>
  prepareAppearanceCall({
    id: 'a',
    name: PROPOSE_APPEARANCE_CHANGES,
    input: { summary: 'Darker backdrop', set },
  });

const WHERE = 'The background shows behind the 3D preview in Bins and Baseplate.';
const NEW_LAYOUTS = 'New layouts start from these defaults. The open layout stays as it is.';

describe('AskAiAppearanceChanges', () => {
  beforeEach(() => {
    useSettingsStore.getState().updateSettings({
      theme: 'dark',
      uiDensity: 'default',
      previewBackground: 'theme',
    });
  });

  afterEach(() => {
    act(() => {
      setAppearancePreview(null);
      useSettingsStore.getState().resetSettingKeys(['theme', 'uiDensity', 'previewBackground']);
    });
  });

  it('names each setting and its values as Settings names them', () => {
    const waiting = card([
      { path: 'theme', value: 'light' },
      { path: 'previewBackground', value: '#34363b' },
    ]);
    act(() => showAppearancePreview(waiting));
    render(<AskAiAppearanceChanges call={waiting} previewing toolMode="designer" />);
    expect(screen.getByText('Theme')).toBeInTheDocument();
    expect(screen.getByText('Dark')).toBeInTheDocument();
    expect(screen.getByText('Light')).toBeInTheDocument();
    expect(screen.getByText('Theme default')).toBeInTheDocument();
    expect(screen.getByText('Charcoal')).toBeInTheDocument();
    expect(screen.getByText('The app shows these changes until you choose.')).toBeInTheDocument();
    expect(screen.queryByText(WHERE)).not.toBeInTheDocument();
  });

  it('shows a custom background as its hex', () => {
    render(
      <AskAiAppearanceChanges
        call={card([{ path: 'previewBackground', value: '#123456' }])}
        previewing={false}
        toolMode="baseplate"
      />
    );
    expect(screen.getByText('#123456')).toBeInTheDocument();
  });

  it('says where the background shows when the tool on screen has no 3D preview', () => {
    const waiting = card([{ path: 'previewBackground', value: '#ffffff' }]);
    act(() => showAppearancePreview(waiting));
    render(<AskAiAppearanceChanges call={waiting} previewing toolMode="layout" />);
    expect(screen.getByText(WHERE)).toBeInTheDocument();
    expect(
      screen.queryByText('The app shows these changes until you choose.')
    ).not.toBeInTheDocument();
  });

  it('lists the theme and the density under the Appearance heading, and previews the theme', () => {
    const waiting = card([
      { path: 'theme', value: 'light' },
      { path: 'uiDensity', value: 'compact' },
    ]);
    act(() => showAppearancePreview(waiting));
    render(<AskAiAppearanceChanges call={waiting} previewing toolMode="layout" />);
    expect(screen.getByText('Appearance')).toBeInTheDocument();
    expect(screen.getByText('Theme')).toBeInTheDocument();
    expect(screen.getByText('UI density')).toBeInTheDocument();
    expect(screen.getByText('Compact')).toBeInTheDocument();
    expect(screen.getByText('The UI density changes when you apply.')).toBeInTheDocument();
    expect(screen.getByText('The app shows these changes until you choose.')).toBeInTheDocument();
  });

  it('says that the density changes at Apply', () => {
    render(
      <AskAiAppearanceChanges
        call={card([{ path: 'uiDensity', value: 'compact' }])}
        previewing
        toolMode="layout"
      />
    );
    expect(screen.getByText('The UI density changes when you apply.')).toBeInTheDocument();
    expect(
      screen.queryByText('The app shows these changes until you choose.')
    ).not.toBeInTheDocument();
  });

  it("shows the Labs tab's warning before Apply when the card turns on Sliding Tray", () => {
    const tray = prepareAppearanceCall({
      id: 'tray',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'Turn on the tray', set: [{ path: 'labs.sliding_tray', value: true }] },
    });
    render(<AskAiAppearanceChanges call={tray} previewing toolMode="designer" />);
    expect(screen.getByText('Sliding Tray')).toBeInTheDocument();
    expect(screen.getByText(/the printed fit is unverified/)).toBeInTheDocument();
  });

  it('shows no Labs warning for a low-risk feature', () => {
    const places = prepareAppearanceCall({
      id: 'places',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'Turn on Places', set: [{ path: 'labs.places', value: true }] },
    });
    render(<AskAiAppearanceChanges call={places} previewing toolMode="layout" />);
    expect(screen.getByText('Find What Your Bins Hold')).toBeInTheDocument();
    expect(screen.queryByText(/unverified/)).not.toBeInTheDocument();
  });

  it('says that a new-layout default leaves the open layout as it is', () => {
    render(
      <AskAiAppearanceChanges
        call={card([{ path: 'defaultPrintBedSize', value: 300 }])}
        previewing
        toolMode="layout"
      />
    );
    expect(screen.getByText('Layout defaults')).toBeInTheDocument();
    expect(screen.getByText('Print bed width')).toBeInTheDocument();
    expect(screen.getByText('300')).toBeInTheDocument();
    expect(screen.getByText(NEW_LAYOUTS)).toBeInTheDocument();
    expect(
      screen.queryByText('The app shows these changes until you choose.')
    ).not.toBeInTheDocument();
  });

  it('says nothing of new layouts for an appearance setting', () => {
    render(
      <AskAiAppearanceChanges
        call={card([{ path: 'theme', value: 'light' }])}
        previewing
        toolMode="layout"
      />
    );
    expect(screen.queryByText(NEW_LAYOUTS)).not.toBeInTheDocument();
  });

  it('warns when a hand edit since the card leaves nothing to change', () => {
    const waiting = card([{ path: 'theme', value: 'light' }]);
    render(<AskAiAppearanceChanges call={waiting} previewing toolMode="layout" />);
    act(() => useSettingsStore.getState().updateSetting('theme', 'light'));
    expect(screen.getByRole('status')).toHaveTextContent(
      'These changes do not fit the settings now'
    );
  });
});
