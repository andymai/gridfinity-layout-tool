import { useEffect, useRef, useState, type ReactNode } from 'react';
import { showFoldProps, useRevealWithin } from '../showMe';
import { useTabsContext } from './Tabs';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface TabsPanelProps {
  /**
   * Id of the tab this panel belongs to.
   */
  tabId: string;

  /**
   * Id of the currently selected tab.
   */
  activeTab: string;

  /**
   * Panel content.
   */
  children: ReactNode;

  /**
   * Additional classes for the panel container.
   */
  className?: string;

  /**
   * Keep the panel mounted but hidden when inactive.
   * @default false
   */
  keepMounted?: boolean;
}

/**
 * Content panel wired to a Tabs.List tab. Must be used within Tabs.Root.
 * Unmounts when inactive unless keepMounted; receives tabIndex={0} only
 * when its content has no focusable element.
 *
 * @example
 * <Tabs.Panel tabId="general" activeTab={tab}>
 *   <GeneralSettings />
 * </Tabs.Panel>
 *
 * @example
 * // Preserve form state across tab switches
 * <Tabs.Panel tabId="export" activeTab={tab} keepMounted>
 *   <ExportForm />
 * </Tabs.Panel>
 */
export function TabsPanel({
  tabId,
  activeTab,
  children,
  className,
  keepMounted = false,
}: TabsPanelProps) {
  const { idPrefix } = useTabsContext();
  const panelRef = useRef<HTMLDivElement>(null);
  const [hasFocusable, setHasFocusable] = useState(false);
  // React schedules a render for an equal value set just after a store render. A burst of store
  // writes in one task then passes React's limit of 50 nested updates, so only a change is set.
  const givenFocusable = useRef(false);
  const isActive = tabId === activeTab;
  const tabButtonId = `${idPrefix}-tab-${tabId}`;
  // The panel does not own the active tab, so it selects itself the way a
  // reader does: with its own tab button.
  useRevealWithin(panelRef, () => {
    if (!isActive) document.getElementById(tabButtonId)?.click();
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const next = panel.querySelector(FOCUSABLE_SELECTOR) !== null;
    if (next === givenFocusable.current) return;
    givenFocusable.current = next;
    setHasFocusable(next);
  }, [children, isActive]);

  if (!isActive && !keepMounted) return null;

  return (
    <div
      ref={panelRef}
      role="tabpanel"
      id={`${idPrefix}-panel-${tabId}`}
      aria-labelledby={tabButtonId}
      hidden={!isActive}
      {...(keepMounted ? showFoldProps : {})}
      tabIndex={hasFocusable ? undefined : 0}
      className={className}
    >
      {children}
    </div>
  );
}
