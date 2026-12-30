import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SettingsModal } from './SettingsModal';

const mockOnClose = vi.hoisted(() => vi.fn());

vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({ isMobile: false, isTablet: false, isDesktop: true }),
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('./TabNavigation/TabNavigation', () => ({
  TabNavigation: ({
    activeTab,
    onTabChange,
  }: {
    activeTab: string;
    onTabChange: (tab: string) => void;
  }) => (
    <div role="tablist" data-testid="tab-nav">
      <button role="tab" onClick={() => onTabChange('general')}>
        {activeTab}
      </button>
    </div>
  ),
}));

vi.mock('./tabs/GeneralTab/GeneralTab', () => ({
  GeneralTab: () => <div data-testid="general-tab">General</div>,
}));
vi.mock('./tabs/AppearanceTab/AppearanceTab', () => ({
  AppearanceTab: () => (
    <div data-testid="appearance-tab">
      <section id="theme">Theme</section>
    </div>
  ),
}));
vi.mock('./tabs/AccountTab/AccountTab', () => ({
  AccountTab: () => <div data-testid="account-tab">Account</div>,
}));
vi.mock('./tabs/DefaultsTab/DefaultsTab', () => ({
  DefaultsTab: () => <div data-testid="defaults-tab">Defaults</div>,
}));
vi.mock('./tabs/PrintTab/PrintTab', () => ({
  PrintTab: () => <div data-testid="print-tab">Print</div>,
}));
vi.mock('./tabs/CategoriesTab/CategoriesTab', () => ({
  CategoriesTab: () => <div data-testid="categories-tab">Categories</div>,
}));
vi.mock('./tabs/PrivacyTab/PrivacyTab', () => ({
  PrivacyTab: () => <div data-testid="privacy-tab">Privacy</div>,
}));
vi.mock('./tabs/StorageTab/StorageTab', () => ({
  StorageTab: () => <div data-testid="storage-tab">Storage</div>,
}));
vi.mock('./tabs/LabsTab/LabsTab', () => ({
  LabsTab: () => <div data-testid="labs-tab">Labs</div>,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ resetSettings: vi.fn() }),
}));

vi.mock('@/core/store/toast', () => ({
  useToastStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ addToast: vi.fn() }),
  INITIAL_TOAST_STATE: {},
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: () => null,
}));

vi.mock('@/features/onboarding', () => ({
  resetOnboarding: vi.fn(),
}));

describe('SettingsModal', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockOnClose.mockClear();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<SettingsModal isOpen={false} onClose={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders dialog when open', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('renders general tab by default', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByTestId('general-tab')).toBeInTheDocument();
  });

  it('renders specified initial tab', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} initialTab="defaults" />);
    expect(screen.getByTestId('defaults-tab')).toBeInTheDocument();
  });

  it('opens at the section that it is given', async () => {
    const scrolledTo: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTo.push(this);
    };
    render(
      <SettingsModal isOpen onClose={vi.fn()} initialTab="appearance" initialSection="theme" />
    );
    await vi.waitFor(() => expect(scrolledTo).toEqual([screen.getByText('Theme')]));
  });

  it('displays settings title', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByText('settings.title')).toBeInTheDocument();
  });

  it('renders reset all settings button', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByText('settings.resetTabDefaults')).toBeInTheDocument();
  });

  it('renders legal links in footer', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByText('settings.privacyPolicy')).toBeInTheDocument();
    expect(screen.getByText('settings.termsOfService')).toBeInTheDocument();
  });

  it('renders reset onboarding button in footer', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByText('settings.resetOnboarding')).toBeInTheDocument();
  });

  it('Escape key calls onClose', () => {
    render(<SettingsModal isOpen={true} onClose={mockOnClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('clicking overlay calls onClose', () => {
    render(<SettingsModal isOpen={true} onClose={mockOnClose} />);
    // The DS Dialog overlay is the backdrop with onClick={onClose}.
    const overlay = screen.getByTestId('dialog-overlay');
    fireEvent.click(overlay);
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('clicking modal content does NOT call onClose', () => {
    render(<SettingsModal isOpen={true} onClose={mockOnClose} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(mockOnClose).not.toHaveBeenCalled();
  });
});
