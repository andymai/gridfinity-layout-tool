import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  IconButton,
  Menu,
  cn,
  focusRing,
  interactiveTransition,
  variantColors,
} from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useToastStore } from '@/core/store/toast';
import { trackEvent } from '@/shared/analytics/posthog';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { DocsLink } from '@/shared/components/DocsLink';
import { KofiHelpPopover } from '@/shared/components/KofiHelpPopover';
import { LanguageSelector } from '@/shared/components/LanguageSelector';
import { useHeaderFit } from '@/shared/hooks/useHeaderFit';
import {
  ASK_AI_ICON_PATHS,
  GITHUB_ICON_PATH,
  ICON_PATHS,
  REDDIT_ICON_PATH,
} from '@/shared/constants/iconPaths';
import {
  DOCS_URL,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
  KOFI_URL,
  REDDIT_GRIDFINITY_URL,
} from '@/shared/constants/links';
import { finishKofiHelp, needsKofiHelp } from '@/shared/support/kofiHelp';

/**
 * The right end of a tool's header, in three groups and the Ko-fi button: help
 * (Ask AI, Docs, Help), community (Feedback, GitHub, r/gridfinity) and the
 * app (language, Settings).
 *
 * The bar measures its row (`useHeaderFit`) and gives up room in the order of
 * `AT`, so nothing hides while the row has room for it. The menu holds only
 * what the bar does not show.
 */
export interface HeaderSupportLinksProps {
  /**
   * Fold every action except the language selector into the overflow menu.
   *
   * For narrow headers that still have to offer Help, Feedback and the rest:
   * hiding the cluster entirely is what left the mobile /community route with
   * no way to reach any of them.
   */
  compact?: boolean;

  /** In compact mode, keep the Ko-fi button beside the menu rather than in it. */
  keepKofi?: boolean;

  /**
   * Render the language selector beside the menu. A phone header too narrow
   * for it can drop it, since Settings carries the same choice.
   */
  showLanguage?: boolean;

  /**
   * Extra items pinned above the links, with a divider beneath them.
   *
   * Lets the header park a secondary LAYOUT action here rather than spend a
   * top-level slot on it. Kept as a slot so this shared component stays
   * ignorant of any feature.
   */
  leadingItems?: ReactNode;

  /** The Ask AI toggle, first in the help group. A slot, because the shell owns it. */
  askAi?: ReactNode;
}

/** The form at which each part of the bar gives up room, in the order that the bar gives it up. */
const AT = {
  feedbackIcon: 1,
  languageIcon: 2,
  helpIcon: 3,
  kofiShort: 4,
  communityFolds: 5,
  docsIcon: 6,
  kofiIcon: 7,
} as const;
const FORMS = 8;

export function HeaderSupportLinks({
  compact = false,
  keepKofi = false,
  showLanguage = true,
  leadingItems,
  askAi,
}: HeaderSupportLinksProps = {}) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const ask = useAskAiEntry((s) => s.ask);
  // The labels are what a form's width depends on, so they name the widths to keep.
  const labels = [
    t('header.docs'),
    t('header.help'),
    t('header.sendFeedback'),
    t('header.supportOnKofi'),
    String(showLanguage),
  ].join('|');
  const { part, form } = useHeaderFit(FORMS, labels);
  const folded = compact || form >= AT.communityFolds;
  const feedbackToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overflowRef = useRef<HTMLButtonElement>(null);
  const kofiRef = useRef<HTMLButtonElement>(null);
  const [kofiHelpOpen, setKofiHelpOpen] = useState(false);
  const [overflow, setOverflow] = useState<{ open: boolean; position: { x: number; y: number } }>({
    open: false,
    position: { x: 0, y: 0 },
  });

  useEffect(() => {
    return () => {
      if (feedbackToastTimer.current) {
        clearTimeout(feedbackToastTimer.current);
      }
    };
  }, []);

  const handleFeedbackClick = () => {
    window.open(GITHUB_ISSUES_URL, '_blank', 'noopener,noreferrer');
    trackEvent('feedback_link_clicked', { source: 'header' });

    if (feedbackToastTimer.current) clearTimeout(feedbackToastTimer.current);
    feedbackToastTimer.current = setTimeout(() => {
      useToastStore.getState().addToast({
        message: t('engagement.feedbackThankYou'),
        type: 'success',
        duration: 8000,
        action: {
          label: t('engagement.support'),
          onClick: () => {
            trackEvent('kofi_clicked', { source: 'feedback_thankyou' });
            window.open(KOFI_URL, '_blank', 'noopener,noreferrer');
          },
        },
      });
      feedbackToastTimer.current = null;
    }, 1000);
  };

  const handleHelpClick = () => {
    window.dispatchEvent(new Event('open-help-modal'));
  };

  const handleSettingsClick = () => {
    // CustomEvent (not plain Event) to match the contract: the listener reads an
    // optional `detail.tab`. This dispatcher opens the default tab.
    window.dispatchEvent(new CustomEvent('open-settings-modal'));
  };

  const openKofi = () => {
    trackEvent('kofi_clicked', { source: 'header' });
    window.open(KOFI_URL, '_blank', 'noopener,noreferrer');
  };

  const handleKofiClick = () => {
    if (kofiHelpOpen) {
      setKofiHelpOpen(false);
      return;
    }
    if (!needsKofiHelp(locale)) {
      openKofi();
      return;
    }
    trackEvent('kofi_help_shown', { locale });
    setKofiHelpOpen(true);
  };

  const handleKofiContinue = () => {
    setKofiHelpOpen(false);
    finishKofiHelp();
    openKofi();
  };

  const handleRedditClick = () => {
    trackEvent('reddit_link_clicked', { source: 'header' });
  };

  const toggleOverflow = () => {
    setKofiHelpOpen(false);
    const rect = overflowRef.current?.getBoundingClientRect();
    setOverflow((previous) =>
      previous.open
        ? { ...previous, open: false }
        : {
            open: true,
            position: { x: rect?.right ?? 0, y: (rect?.bottom ?? 0) + 4 },
          }
    );
  };

  const feedbackIcon = (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
      />
    </svg>
  );
  const githubIcon = (
    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
      <path d={GITHUB_ICON_PATH} />
    </svg>
  );
  const redditIcon = (
    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d={REDDIT_ICON_PATH} />
    </svg>
  );

  const overflowMenu = (
    <Menu.Root
      open={overflow.open}
      onClose={() => setOverflow((previous) => ({ ...previous, open: false }))}
      position={overflow.position}
      align="end"
    >
      {leadingItems && (
        <>
          {leadingItems}
          <Menu.Divider />
        </>
      )}
      <Menu.Item onClick={handleFeedbackClick} icon={compact ? undefined : feedbackIcon}>
        {t('header.sendFeedback')}
      </Menu.Item>
      {compact && (
        <>
          <Menu.Item onClick={handleHelpClick}>{t('header.helpAndShortcuts')}</Menu.Item>
          <Menu.Item onClick={handleSettingsClick}>{t('sidebar.settings')}</Menu.Item>
          {ask && (
            <Menu.Item
              onClick={() => ask({ way: 'menu' })}
              icon={
                <svg fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                  {ASK_AI_ICON_PATHS.map((d) => (
                    <path key={d} d={d} />
                  ))}
                </svg>
              }
            >
              {t('askAi.title')}
            </Menu.Item>
          )}
          <Menu.Item
            href={DOCS_URL}
            icon={
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                {ICON_PATHS.bookOpen.map((d) => (
                  <path
                    key={d}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d={d}
                  />
                ))}
              </svg>
            }
          >
            {t('header.docs')}
          </Menu.Item>
        </>
      )}
      <Menu.Item href={GITHUB_REPO_URL} icon={githubIcon}>
        {t('header.starOnGithubLong')}
      </Menu.Item>
      <Menu.Item
        href={REDDIT_GRIDFINITY_URL}
        onClick={handleRedditClick}
        aria-label={t('common.redditCommunityAria')}
        icon={redditIcon}
      >
        {t('common.redditCommunity')}
      </Menu.Item>
      {compact && !keepKofi && (
        <Menu.Item onClick={handleKofiClick}>{t('header.supportOnKofi')}</Menu.Item>
      )}
    </Menu.Root>
  );

  const overflowTrigger = (
    <IconButton
      ref={overflowRef}
      size="sm"
      aria-label={t('header.moreLinks')}
      aria-haspopup="menu"
      aria-expanded={overflow.open}
      title={t('header.moreLinks')}
      onClick={toggleOverflow}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        {ICON_PATHS.dotsHorizontal.map((d) => (
          <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
        ))}
      </svg>
    </IconButton>
  );

  // Ko-fi support — the official Widget_2 button reproduced natively (the site's
  // CSP blocks the remote ko-fi script). Accent fill via btn-primary, official
  // animated cup logo, white label like the widget.
  const kofiLabel =
    compact || form >= AT.kofiIcon
      ? null
      : form >= AT.kofiShort
        ? 'Ko-fi'
        : t('header.supportOnKofi');
  const kofiButton = (
    <Button
      ref={kofiRef}
      variant="primary"
      onClick={handleKofiClick}
      className="px-3 h-8 text-sm leading-none flex items-center gap-1.5"
      style={{ color: '#fff', textShadow: '0 1px 1px rgba(34, 34, 34, 0.15)' }}
      title={t('header.supportOnKofi')}
      aria-label={t('header.supportOnKofi')}
      aria-expanded={kofiHelpOpen || undefined}
    >
      <img src="/kofi-cup.png" alt="" aria-hidden="true" className="kofi-cup-wiggle h-4 w-auto" />
      {kofiLabel !== null && <span>{kofiLabel}</span>}
    </Button>
  );

  const kofiHelp = (
    <KofiHelpPopover
      anchorRef={compact && !keepKofi ? overflowRef : kofiRef}
      isOpen={kofiHelpOpen}
      onClose={() => setKofiHelpOpen(false)}
      onContinue={handleKofiContinue}
    />
  );

  if (compact) {
    return (
      <>
        {askAi}
        {showLanguage && <LanguageSelector />}
        {overflowTrigger}
        {overflowMenu}
        {keepKofi && kofiButton}
        {kofiHelp}
      </>
    );
  }

  const group = 'flex items-center gap-1 [&>*]:shrink-0';
  const iconLink = cn(
    'inline-flex h-8 w-8 items-center justify-center rounded-md',
    interactiveTransition,
    ...focusRing,
    ...variantColors.ghost
  );
  return (
    <>
      <div
        ref={part}
        // Present at every form but the last, where the row goes rigid (HEADER_FIT_ROW).
        data-fit-open={form < FORMS - 1 ? '' : undefined}
        className="flex shrink-0 items-center gap-3 [&>*]:shrink-0"
      >
        <div className={group}>
          {askAi}
          <DocsLink
            label={t('header.docs')}
            ariaLabel={t('header.openDocs')}
            labelClassName={form >= AT.docsIcon ? 'hidden' : undefined}
          />
          <Button
            variant="ghost"
            onClick={handleHelpClick}
            className="px-2.5 h-8 text-sm leading-none text-content-secondary flex items-center gap-1.5"
            title={t('header.showHelp')}
            aria-label={t('header.helpAndShortcuts')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            {form < AT.helpIcon && <span>{t('header.help')}</span>}
          </Button>
        </div>

        <div className={group}>
          {folded ? (
            overflowTrigger
          ) : (
            <>
              {/* Feedback opens GitHub Issues, then a thank-you toast that names Ko-fi. */}
              <Button
                variant="ghost"
                onClick={handleFeedbackClick}
                className="px-2.5 h-8 text-sm leading-none text-content-secondary flex items-center gap-1.5"
                title={t('header.sendFeedback')}
                aria-label={t('header.sendFeedback')}
              >
                {feedbackIcon}
                {form < AT.feedbackIcon && <span>{t('header.sendFeedback')}</span>}
              </Button>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                title={t('header.starOnGithubLong')}
                aria-label={t('header.starOnGithubLong')}
                className={iconLink}
              >
                {githubIcon}
              </a>
              <a
                href={REDDIT_GRIDFINITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                title={t('common.redditCommunity')}
                aria-label={t('common.redditCommunityAria')}
                className={iconLink}
                onClick={handleRedditClick}
              >
                {redditIcon}
              </a>
            </>
          )}
        </div>

        <div className={group}>
          {showLanguage && <LanguageSelector iconOnly={form >= AT.languageIcon} />}
          {/* Settings is app-wide, so it lives here on every view. It opens the global modal by a window event. */}
          <IconButton
            size="sm"
            touchTarget={false}
            onClick={handleSettingsClick}
            className="h-8 w-8 text-content-secondary"
            title={t('sidebar.settings')}
            aria-label={t('sidebar.openSettings')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {ICON_PATHS.settings.map((d) => (
                <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
              ))}
            </svg>
          </IconButton>
        </div>

        {kofiButton}
      </div>
      {overflowMenu}
      {kofiHelp}
    </>
  );
}
