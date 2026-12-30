import { useMobileStore, useViewStore } from '@/core/store';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { ICON_PATHS } from '@/shared/constants/iconPaths';

interface NavItem {
  id: 'layers' | 'inspector' | 'categories' | 'print';
  icon: React.ReactNode;
}

// The bar has a fixed height and one line for five words, so large text grows only up to its room.
const ICON = 'size-[min(1.25rem,24px)]';
const LABEL = 'text-[min(0.75rem,4.5vw)] leading-tight';

const navItems: NavItem[] = [
  {
    id: 'layers',
    icon: (
      <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
        />
      </svg>
    ),
  },
  {
    id: 'inspector',
    icon: (
      <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
        />
      </svg>
    ),
  },
  {
    id: 'categories',
    icon: (
      <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"
        />
      </svg>
    ),
  },
  {
    id: 'print',
    icon: (
      <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
        />
      </svg>
    ),
  },
];

/**
 * Bottom navigation bar for mobile layout.
 * Provides tabs for different panels that slide up as bottom sheets, and Export.
 */
export function BottomNavBar() {
  const t = useTranslation();
  const activeMobilePanel = useMobileStore((state) => state.activeMobilePanel);
  const toggleMobilePanel = useMobileStore((state) => state.toggleMobilePanel);

  const openExport = (): void => {
    trackEvent('ui.modalOpen', { modal: 'layoutExport', source: 'bottomNav' });
    useViewStore.getState().setLayoutExportOpen(true);
  };

  // Create label lookup function instead of Record to handle only the nav items we display
  const getLabel = (panelId: 'layers' | 'inspector' | 'categories' | 'print'): string => {
    switch (panelId) {
      case 'layers':
        return t('common.layers');
      case 'inspector':
        return t('mobile.nav.bin');
      case 'categories':
        return t('common.categories');
      case 'print':
        return t('mobile.nav.list');
    }
  };

  return (
    <nav
      data-bottom-nav
      className="bottom-nav flex items-stretch flex-shrink-0"
      style={{
        height: 'calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))',
        backgroundColor: 'var(--bg-secondary)',
        borderTop: '1px solid var(--border-subtle)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {navItems.map((item) => {
        const isActive = activeMobilePanel === item.id;
        const label = getLabel(item.id);
        return (
          <Button
            key={item.id}
            variant="ghost"
            onClick={() => toggleMobilePanel(item.id)}
            className="min-w-[44px] flex-auto flex flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-none px-0.5 hover:bg-transparent"
            style={{
              color: isActive ? 'var(--color-primary)' : 'var(--text-tertiary)',
              backgroundColor: isActive ? 'var(--bg-hover)' : 'transparent',
            }}
            aria-pressed={isActive}
          >
            {item.icon}
            <span className={LABEL}>{label}</span>
          </Button>
        );
      })}
      <Button
        variant="contrast"
        onClick={openExport}
        className="m-1 flex h-auto min-w-0 flex-auto flex-col items-center justify-center gap-0.5 whitespace-nowrap px-0.5 py-0"
      >
        <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          {ICON_PATHS.download.map((d) => (
            <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
          ))}
        </svg>
        <span className={LABEL}>{t('header.export')}</span>
      </Button>
    </nav>
  );
}
