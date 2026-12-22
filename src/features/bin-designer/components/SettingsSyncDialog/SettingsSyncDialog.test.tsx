// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const track = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/trackEvent', () => ({ trackEvent: track }));
vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
import { useToastStore } from '@/core/store/toast';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import {
  createVariant,
  loadDesign,
  saveDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { expectOk } from '@/test/testUtils';
import { SettingsSyncDialog } from './SettingsSyncDialog';

async function design(name: string, over: Partial<BinParams> = {}): Promise<SavedDesign> {
  return expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, ...over },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
}
const stored = async (id: DesignId): Promise<BinParams | undefined> =>
  expectOk(await loadDesign(id)).params;
const edit = async (saved: SavedDesign): Promise<void> => {
  useDesignerStore.getState().loadDesign(expectOk(await loadDesign(saved.id)));
};
const openDialog = (ids: readonly string[] = []): void => {
  act(() => useDesignerStore.getState().setSettingsSyncTargets(ids));
};
const box = (name: string | RegExp): Promise<HTMLElement> =>
  screen.findByRole('checkbox', { name });
const copyButton = (): HTMLElement => screen.getByRole('button', { name: /^Copy to \d+ design/ });
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

describe('SettingsSyncDialog', () => {
  beforeEach(async () => {
    useDesignerStore.setState((state) => ({
      currentDesignId: null,
      ui: { ...state.ui, settingsSyncTargets: null },
    }));
    useToastStore.setState({ toasts: [] });
    track.mockClear();
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('gridfinity-designer-v1');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('could not delete the database'));
    });
  });

  it('copies the ticked settings of the open design and undoes them from the message', async () => {
    const source = await design('Source', { wallThickness: 1.6, height: 6 });
    const small = await design('Small', { width: 1 });
    await design('Untouched');
    await edit(source);
    render(<SettingsSyncDialog />);
    openDialog();

    const wall = await box(/^Wall thickness/);
    expect(wall).toHaveAttribute('aria-checked', 'true');
    expect(await box(/^Height/)).toHaveAttribute('aria-checked', 'false');
    expect(copyButton()).toBeDisabled();
    fireEvent.click(await box('Small'));
    fireEvent.click(copyButton());

    await waitFor(() => expect(useDesignerStore.getState().ui.settingsSyncTargets).toBeNull());
    expect(await stored(small.id)).toMatchObject({ width: 1, height: 3, wallThickness: 1.6 });
    expect(toasts()).toEqual(['Copied settings to 1 design.']);

    await act(async () => {
      await useToastStore.getState().toasts[0].action?.onClick();
    });
    expect(await stored(small.id)).toMatchObject({ wallThickness: 1.2 });
    expect(toasts().at(-1)).toBe('Put 1 design back as it was.');
  });

  it('says before the copy which setting a design cannot take', async () => {
    const source = await design('Source', {
      wallThickness: 1.6,
      base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
    });
    await design('Scooped', { scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    await edit(source);
    render(<SettingsSyncDialog />);
    openDialog();
    fireEvent.click(await box(/^Finger scoop/));
    fireEvent.click(await box(/^Finger scoop/));
    fireEvent.click(await box('Scooped'));
    const row = within(await box('Scooped'));
    expect(row.getByText(/ · 1 setting changes$/)).toBeInTheDocument();
    expect(row.getByText(/^Skips Lightweight/)).toBeInTheDocument();
    expect(copyButton()).toBeEnabled();
  });

  it('starts with the designs from the list, and with the open design as the source', async () => {
    const source = await design('Source', { wallThickness: 1.6 });
    const one = await design('One');
    const two = await design('Two');
    await edit(source);
    render(<SettingsSyncDialog />);
    openDialog([one.id, two.id, source.id]);
    expect(await box('One')).toHaveAttribute('aria-checked', 'true');
    expect(await box('Two')).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('checkbox', { name: 'Source' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Copy from' })).toHaveValue(source.id);
  });

  it('starts with the source and the ticks that Ask AI asked for', async () => {
    const open = await design('Open', { wallThickness: 1.6 });
    const asked = await design('Asked', {
      wallThickness: 2,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
    const target = await design('Target');
    await edit(open);
    render(<SettingsSyncDialog />);
    act(() =>
      useDesignerStore
        .getState()
        .openSettingsSync([target.id], { sourceId: asked.id, ticked: ['scoop', 'walls'] })
    );
    expect(await box('Target')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('combobox', { name: 'Copy from' })).toHaveValue(asked.id);
    expect(await box(/^Finger scoop/)).toHaveAttribute('aria-checked', 'true');
    expect(await box(/^Wall thickness/)).toHaveAttribute('aria-checked', 'false');
    act(() => useDesignerStore.getState().setSettingsSyncTargets(null));
    expect(useDesignerStore.getState().ui.settingsSyncAsked).toBeNull();
  });

  it('shows no form when the source that Ask AI asked for is gone', async () => {
    const target = await design('Target');
    await design('Other', { wallThickness: 1.6 });
    render(<SettingsSyncDialog />);
    act(() =>
      useDesignerStore
        .getState()
        .openSettingsSync([target.id], { sourceId: 'deleted', ticked: ['walls'] })
    );
    expect(
      await screen.findByText(
        'The design to copy from is no longer saved. Close this window and ask again.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Copy from' })).toBeNull();
  });

  it('starts the ticks again for another source', async () => {
    const source = await design('Source', { wallThickness: 1.6 });
    const other = await design('Other', { scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    await edit(source);
    render(<SettingsSyncDialog />);
    openDialog();
    expect(await box(/^Finger scoop/)).toHaveAttribute('aria-checked', 'false');
    fireEvent.change(screen.getByRole('combobox', { name: 'Copy from' }), {
      target: { value: other.id },
    });
    expect(await box(/^Finger scoop/)).toHaveAttribute('aria-checked', 'true');
    expect(await box(/^Wall thickness/)).toHaveAttribute('aria-checked', 'false');
    expect(await box('Source')).toBeInTheDocument();
  });

  it('offers the parent of a linked variant instead of the variant', async () => {
    const source = await design('Source', { wallThickness: 1.6 });
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    await edit(source);
    render(<SettingsSyncDialog />);
    openDialog([variant.id]);
    expect(await box('Parent')).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('checkbox', { name: 'Variant' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add parent' }));
    expect(await box('Parent')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/ · Changes with Parent$/)).toBeInTheDocument();
    fireEvent.click(copyButton());
    await waitFor(async () =>
      expect(await stored(variant.id)).toMatchObject({ wallThickness: 1.6 })
    );
  });

  it('takes settings from a design that the maker picks', async () => {
    const other = await design('Other', { wallThickness: 1.6 });
    const open = await design('Open');
    await edit(open);
    render(<SettingsSyncDialog />);
    act(() =>
      useDesignerStore
        .getState()
        .setSettingsSyncTargets([open.id], { way: 'panel', direction: 'from' })
    );
    expect(await box('Open')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByRole('checkbox')[0]).toBe(await box('Open'));
    const from = screen.getByRole('combobox', { name: 'Copy from' });
    expect(from).toHaveValue('');
    expect(within(from).queryByRole('option', { name: 'Open' })).toBeNull();
    expect(copyButton()).toBeDisabled();
    fireEvent.change(from, { target: { value: other.id } });
    expect(await box(/^Wall thickness/)).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(copyButton());
    await waitFor(async () => expect(await stored(open.id)).toMatchObject({ wallThickness: 1.6 }));
    expect(track.mock.calls.filter(([name]) => String(name).startsWith('copy_'))).toEqual([
      ['copy_settings_opened', { way: 'panel', direction: 'from' }],
      ['copy_settings_completed', { way: 'panel', direction: 'from', designs: 1, settings: 1 }],
    ]);
  });

  it('says so when there is no design to take settings from', async () => {
    const open = await design('Open');
    await edit(open);
    render(<SettingsSyncDialog />);
    act(() =>
      useDesignerStore
        .getState()
        .setSettingsSyncTargets([open.id], { way: 'panel', direction: 'from' })
    );
    expect(await screen.findByText('No other bin designs here')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Copy from' })).toBeNull();
  });

  it('starts from the design whose menu opened it, with its own ticks', async () => {
    await edit(await design('Open'));
    const picked = await design('Picked', { wallThickness: 1.6 });
    render(<SettingsSyncDialog />);
    act(() =>
      useDesignerStore
        .getState()
        .openSettingsSync([], { sourceId: picked.id, ticked: null }, 'library_menu')
    );
    expect(await box(/^Wall thickness/)).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('combobox', { name: 'Copy from' })).toHaveValue(picked.id);
  });

  it('copies from a design that is not saved yet', async () => {
    const target = await design('Target');
    act(() => {
      useDesignerStore.getState().newDesign();
      useDesignerStore.getState().setParams({ wallThickness: 2 });
    });
    render(<SettingsSyncDialog />);
    openDialog();
    fireEvent.click(await box('Target'));
    fireEvent.click(copyButton());
    await waitFor(async () => expect(await stored(target.id)).toMatchObject({ wallThickness: 2 }));
  });
});
