import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLabsStore } from '@/core/store/labs';
import { useSettingsStore } from '@/core/store/settings';
import { REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import { resetAllStores } from '@/test/testUtils';
import {
  checkAskAiAvailability,
  resetAskAiAvailability,
  useAskAiStore,
} from '../../store/askAiStore';
import { AskAiButton } from './AskAiButton';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  resetAllStores();
  resetAskAiAvailability();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  resetAskAiAvailability();
  vi.unstubAllGlobals();
});

describe('AskAiButton', () => {
  it('stays hidden while the app door is off', async () => {
    fetchMock.mockResolvedValue(Response.json({ enabled: false, resting: false }));
    render(<AskAiButton />);
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/docs-ask?door=app', expect.anything())
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('stays hidden with the door open while the Labs flag is off, and shows once it is on', async () => {
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false }));
    render(<AskAiButton />);
    await act(() => checkAskAiAvailability());
    expect(useAskAiStore.getState().door).toBe(true);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    act(() => void useLabsStore.getState().enableFeature('ask_ai'));
    expect(screen.getByRole('button', { name: 'Ask AI' })).toBeInTheDocument();
  });

  it('asks the server nothing while Show Ask AI is off, and asks when it turns on', async () => {
    const show = (on: boolean) => useSettingsStore.getState().updateSetting('showAskAi', on);
    useLabsStore.getState().enableFeature('ask_ai');
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false }));
    show(false);
    render(<AskAiButton />);
    await act(() => Promise.resolve());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    act(() => show(true));
    expect(await screen.findByRole('button', { name: 'Ask AI' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    ['with its label', false],
    ['as an icon', true],
  ])('carries the mark that the phone headers read, %s', async (_form, iconOnly) => {
    useLabsStore.getState().enableFeature('ask_ai');
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false }));
    render(<AskAiButton iconOnly={iconOnly} />);
    const button = await screen.findByRole('button', { name: 'Ask AI' });
    const mark = /group-has-\[(.+)\]\/actions/.exec(REDO_GIVES_WAY)?.[1] ?? '';
    expect(mark).not.toBe('');
    expect(button.matches(mark)).toBe(true);
  });

  it('stays hidden with the Labs flag on while the door is closed', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    fetchMock.mockResolvedValue(Response.json({ enabled: false, resting: false }));
    render(<AskAiButton />);
    await act(() => checkAskAiAvailability());
    expect(fetchMock).toHaveBeenCalled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows with the door open and the Labs flag on, and opens and closes the panel', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false }));
    render(<AskAiButton />);
    const button = await screen.findByRole('button', { name: 'Ask AI' });
    fireEvent.click(button);
    expect(useAskAiStore.getState().open).toBe(true);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(useAskAiStore.getState().open).toBe(false);
  });
});
