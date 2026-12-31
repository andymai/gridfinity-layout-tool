/**
 * Post-export success view: confirms the download, offers the caller's next
 * step, then makes one support ask. The install offer comes after the ask.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useSessionStore } from '@/core/sync/session/useSession';
import { Button } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { KOFI_URL } from '@/shared/constants/links';
import { InstallAppOffer } from '@/shared/components/ExportDialog/InstallAppOffer';
import { readExportCount } from '@/shared/components/ExportDialog/exportSupportGate';
import { signedInSupporter } from '@/shared/support/kofiAsk';
import { finishKofiHelp } from '@/shared/support/kofiHelp';

/** A maker with fewer exports sees one choice only. */
const MONTHLY_FROM_EXPORTS = 11;

export interface ExportSupportPromptProps {
  /** Resolved download filename, shown in the confirmation line. */
  fileName: string;
  /** Close the dialog. */
  onDone: () => void;
  /** Analytics source tag, e.g. 'bin_designer_export' / 'baseplate_export'. */
  source: string;
  /** The caller's next step, shown first, under the download line. */
  nextStep?: ReactNode;
  /** Whether to show the support ask. Off when the view is open only for `nextStep`. */
  showSupport?: boolean;
}

export function ExportSupportPrompt({
  fileName,
  onDone,
  source,
  nextStep,
  showSupport = true,
}: ExportSupportPromptProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const [exportCount] = useState(readExportCount);
  const shownTrackedRef = useRef(false);
  // A signed-out maker cannot be a recognized supporter, so only a signed-in one waits for the server.
  const [supporter, setSupporter] = useState<boolean | null>(() =>
    useSessionStore.getState().status === 'authenticated' ? null : false
  );
  const asking = showSupport && supporter === false;

  useEffect(() => {
    if (!showSupport || supporter !== null) return;
    let live = true;
    void signedInSupporter().then((value) => {
      if (live) setSupporter(value);
    });
    return () => {
      live = false;
    };
  }, [showSupport, supporter]);

  useEffect(() => {
    if (!asking || shownTrackedRef.current) return;
    shownTrackedRef.current = true;
    trackEvent('export_support_prompt_shown', { source, export_count: exportCount });
  }, [asking, source, exportCount]);

  const handleKofi = () => {
    trackEvent('kofi_clicked', { source });
    if (locale !== 'en') finishKofiHelp();
    window.open(KOFI_URL, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="flex flex-col items-center px-2 pb-[var(--space-2xl)] pt-2 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-success-muted">
        <svg
          className="h-6 w-6 text-success"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          {ICON_PATHS.check.map((d) => (
            <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d={d} />
          ))}
        </svg>
      </div>

      <p className="text-sm font-medium text-content">
        {t('export.support.downloading', { fileName })}
      </p>

      {nextStep}

      {asking && (
        <>
          <div className="my-4 h-px w-full bg-stroke-subtle" />

          <p className="mb-3 text-sm text-content-secondary">
            {t('export.support.exports', { count: exportCount })}
          </p>

          <Button
            variant="primary"
            fullWidth
            onClick={handleKofi}
            leftIcon={
              <img
                src="/kofi-cup.png"
                alt=""
                aria-hidden="true"
                className="kofi-cup-wiggle h-4 w-auto"
              />
            }
            className="leading-none"
            style={{ color: '#fff', textShadow: '0 1px 1px rgba(34, 34, 34, 0.15)' }}
          >
            {t('header.supportOnKofi')}
          </Button>

          {locale !== 'en' && (
            <p className="mt-3 text-xs text-content-tertiary">{t('export.support.pageHelp')}</p>
          )}
          {exportCount >= MONTHLY_FROM_EXPORTS && (
            <p className="mt-3 text-xs text-content-tertiary">{t('export.support.monthly')}</p>
          )}
        </>
      )}

      <InstallAppOffer />

      <Button variant="secondary" fullWidth onClick={onDone} className="mt-5">
        {t('common.done')}
      </Button>
    </div>
  );
}
