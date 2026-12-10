import type * as DesignSystem from '@/design-system';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppearanceTab } from './AppearanceTab';

const mockUpdateSetting = vi.hoisted(() => vi.fn());
const mockState = vi.hoisted(() => ({
  theme: 'dark',
  accentColor: 'amber',
  uiDensity: 'default',
  previewBackground: 'theme',
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('zustand/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings: mockState,
      updateSetting: mockUpdateSetting,
    }),
}));

vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Checkbox: ({ checked }: { checked: boolean }) => (
      <input type="checkbox" checked={checked} readOnly />
    ),
  };
});

describe('AppearanceTab', () => {
  beforeEach(() => {
    mockUpdateSetting.mockClear();
    mockState.theme = 'dark';
    mockState.accentColor = 'amber';
    mockState.uiDensity = 'default';
    mockState.previewBackground = 'theme';
  });

  it('renders all section headings', () => {
    render(<AppearanceTab />);
    expect(screen.getByText('settings.theme')).toBeInTheDocument();
    expect(screen.getByText('settings.accentColor')).toBeInTheDocument();
    expect(screen.getByText('settings.uiDensity')).toBeInTheDocument();
    expect(screen.getByText('settings.previewBackground')).toBeInTheDocument();
  });

  it('renders theme radio options', () => {
    render(<AppearanceTab />);
    expect(screen.getByText('settings.theme.dark')).toBeInTheDocument();
    expect(screen.getByText('settings.theme.light')).toBeInTheDocument();
    expect(screen.getByText('settings.theme.system')).toBeInTheDocument();
  });

  it('clicking light theme calls updateSetting', () => {
    render(<AppearanceTab />);
    fireEvent.click(screen.getByText('settings.theme.light'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('theme', 'light');
  });

  it('clicking accent color calls updateSetting', () => {
    render(<AppearanceTab />);
    fireEvent.click(screen.getByRole('radio', { name: 'settings.accentColor.violet' }));
    expect(mockUpdateSetting).toHaveBeenCalledWith('accentColor', 'violet');
  });

  it('clicking density option calls updateSetting', () => {
    render(<AppearanceTab />);
    fireEvent.click(screen.getByText('settings.uiDensity.compact'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('uiDensity', 'compact');
  });

  it('sets the 3D preview background from its presets', () => {
    render(<AppearanceTab />);
    fireEvent.click(screen.getByTitle('previewBackground.charcoal'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('previewBackground', '#34363b');
  });

  it('marks the active theme card as checked', () => {
    render(<AppearanceTab />);
    const darkCard = screen.getByRole('radio', { name: 'settings.theme.dark' });
    expect(darkCard).toHaveAttribute('aria-checked', 'true');
  });
});
