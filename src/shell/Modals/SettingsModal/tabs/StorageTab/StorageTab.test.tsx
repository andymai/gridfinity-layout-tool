import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StorageTab } from './StorageTab';
import type { StorageInfo } from './useStorageInfo';
import { ClearRefusedError } from '@/core/storage/dataCleared';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const mockUseStorageInfo = vi.hoisted(() => vi.fn());

vi.mock('./useStorageInfo', () => ({
  useStorageInfo: mockUseStorageInfo,
}));

const baseInfo: StorageInfo = {
  backend: 'indexeddb',
  localStoragePercent: 10,
  indexedDBBytes: 1024,
  quotaBytes: 1024 * 1024,
  layoutCount: 5,
  loading: false,
};

const clearAllAppData = vi.hoisted(() => vi.fn<() => Promise<void>>());
const restartApp = vi.hoisted(() => vi.fn());
vi.mock('@/core/storage/clearAppData', () => ({ clearAllAppData }));
vi.mock('@/core/storage/dataCleared', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  restartApp,
}));

beforeEach(() => {
  restartApp.mockClear();
  clearAllAppData.mockReset();
  mockUseStorageInfo.mockReturnValue(baseInfo);
});

describe('StorageTab', () => {
  it.each([
    ['works', () => Promise.resolve()],
    ['fails', () => Promise.reject(new Error('no database'))],
  ])('starts the app again at its root when the clear %s', async (_title, clear) => {
    clearAllAppData.mockImplementationOnce(clear);
    render(<StorageTab />);
    const button = { name: 'settings.storage.clearAllData' };
    await userEvent.click(screen.getByRole('button', button));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', button));
    await waitFor(() => expect(restartApp).toHaveBeenCalledOnce());
  });

  it('leaves the page to the clear that runs when it is confirmed twice', async () => {
    let finish = (): void => undefined;
    clearAllAppData
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
      .mockRejectedValueOnce(new ClearRefusedError());
    render(<StorageTab />);
    const button = { name: 'settings.storage.clearAllData' };
    for (let confirmed = 1; confirmed <= 2; confirmed++) {
      await userEvent.click(screen.getByRole('button', button));
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', button));
      expect(clearAllAppData).toHaveBeenCalledTimes(confirmed);
    }
    expect(restartApp).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(restartApp).toHaveBeenCalledOnce());
  });

  it('shows loading state when loading is true', () => {
    mockUseStorageInfo.mockReturnValue({ ...baseInfo, loading: true });
    render(<StorageTab />);
    expect(screen.getByText('common.loading')).toBeInTheDocument();
  });

  it('shows healthy status when backend is indexeddb', () => {
    render(<StorageTab />);
    expect(screen.getByText('settings.storage.statusHealthy')).toBeInTheDocument();
    expect(screen.getByText('settings.storage.statusHealthyHint')).toBeInTheDocument();
  });

  it('shows limited status when backend is localstorage', () => {
    mockUseStorageInfo.mockReturnValue({
      ...baseInfo,
      backend: 'localstorage',
      indexedDBBytes: null,
    });
    render(<StorageTab />);
    expect(screen.getByText('settings.storage.statusLimited')).toBeInTheDocument();
    expect(screen.getByText('settings.storage.statusLimitedHint')).toBeInTheDocument();
  });

  it('shows layout count with progress bar', () => {
    render(<StorageTab />);
    expect(screen.getByText('settings.storage.layoutCount_other')).toBeInTheDocument();
    const bar = screen.getAllByRole('progressbar')[0];
    expect(bar).toHaveAttribute('aria-valuenow', '1');
  });

  it('shows database size section when indexeddb backend and indexedDBBytes available', () => {
    render(<StorageTab />);
    expect(screen.getByText('settings.storage.databaseSize')).toBeInTheDocument();
    expect(screen.getByText('1.0 KB')).toBeInTheDocument();
  });

  it('hides database size section when backend is localstorage', () => {
    mockUseStorageInfo.mockReturnValue({
      ...baseInfo,
      backend: 'localstorage',
      indexedDBBytes: null,
    });
    render(<StorageTab />);
    expect(screen.queryByText('settings.storage.databaseSize')).not.toBeInTheDocument();
  });

  it('shows settings cache section with localStorage percent', () => {
    render(<StorageTab />);
    expect(screen.getByText('settings.storage.settingsCache')).toBeInTheDocument();
    expect(screen.getByText('settings.storage.percentUsed')).toBeInTheDocument();
  });

  it('shows warning styling on layout count when count exceeds warning threshold', () => {
    mockUseStorageInfo.mockReturnValue({ ...baseInfo, layoutCount: 460 });
    render(<StorageTab />);
    const maxLabel = screen.getByText('settings.storage.layoutMax');
    expect(maxLabel).toHaveClass('text-warning');
  });

  it('shows warning styling on settings cache when localStorage percent >= 80', () => {
    mockUseStorageInfo.mockReturnValue({ ...baseInfo, localStoragePercent: 85 });
    render(<StorageTab />);
    const limitLabel = screen.getByText('settings.storage.settingsCacheLimit');
    expect(limitLabel).toHaveClass('text-warning');
  });
});
