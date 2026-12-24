// @vitest-environment jsdom
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { SYNC_SETTINGS } from '@/features/bin-designer/utils/settingsSync';
import type { SyncSettingId } from '@/features/bin-designer/utils/settingsSync';
import { SettingChecklist, TickPresets } from './SettingChecklist';

const STARTS: readonly SyncSettingId[] = ['wallThickness', 'magnets'];
const SOURCE = {
  ...DEFAULT_BIN_PARAMS,
  width: 4,
  depth: 6,
  wallThickness: 1.6,
};

function Harness() {
  const [ticked, setTicked] = useState<ReadonlySet<SyncSettingId>>(() => new Set(STARTS));
  return (
    <>
      <TickPresets startsTicked={STARTS} ticked={ticked} onChange={setTicked} />
      <SettingChecklist source={SOURCE} ticked={ticked} onChange={setTicked} />
    </>
  );
}
const preset = (name: string): HTMLElement => screen.getByRole('radio', { name });
const state = (name: string | RegExp): string | null =>
  screen.getByRole('checkbox', { name }).getAttribute('aria-checked');
const tickedSettings = (): number =>
  screen
    .getAllByRole('region')
    .flatMap((group) => within(group).getAllByRole('checkbox').slice(1))
    .filter((row) => row.getAttribute('aria-checked') === 'true').length;

describe('SettingChecklist', () => {
  it('shows what the source bin holds beside each setting', () => {
    render(<Harness />);
    expect(state('Width and depth, 4 × 6')).toBe('false');
    expect(state('Wall thickness, 1.6 mm')).toBe('true');
  });

  it('ticks and clears a whole group from its heading', () => {
    render(<Harness />);
    expect(state('Shape')).toBe('mixed');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Shape' }));
    expect(state('Shape')).toBe('true');
    expect(state(/^Height/)).toBe('true');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Shape' }));
    expect(state('Shape')).toBe('false');
    expect(state(/^Wall thickness/)).toBe('false');
    expect(state(/^Magnet holes/)).toBe('true');
  });

  it('lights the preset that matches the ticks, and none after a tick by hand', () => {
    render(<Harness />);
    expect(preset('Changed')).toBeChecked();
    fireEvent.click(preset('All'));
    expect(tickedSettings()).toBe(SYNC_SETTINGS.length);
    fireEvent.click(preset('None'));
    expect(tickedSettings()).toBe(0);
    fireEvent.click(preset('Changed'));
    expect(tickedSettings()).toBe(STARTS.length);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Height/ }));
    for (const name of ['Changed', 'All', 'None']) expect(preset(name)).not.toBeChecked();
  });
});
