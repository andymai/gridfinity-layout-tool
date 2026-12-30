/**
 * Renders one row in the unified Help search results list. Branches on
 * entry kind: shortcuts get the existing key-cap rendering; features get a
 * "Go to" deep-link button; tips render description-only.
 */

import { Button } from '@/design-system';
import { LockIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import type { HelpEntry } from '@/shared/help/helpEntry';
import { ShortcutBadge } from '@/shared/components/ShortcutBadge';
import type { OffSetting } from '@/features/bin-designer/search/controlAvailability';
import { SETTINGS_SURFACE } from './settingEntries';
import { useOpenHelpEntry } from './useOpenHelpEntry';

interface HelpSearchResultRowProps {
  entry: HelpEntry;
  onJump: () => void;
  /**
   * Whether to render the Go-to deep-link button on feature entries.
   * Defaults to true; mobile suppresses it until mobile surfaces expose
   * data-help-target attributes (planned follow-up).
   */
  showJumpButton?: boolean;
  /** Set when the open design cannot use this setting now. */
  off?: OffSetting | null;
}

export function HelpSearchResultRow({
  entry,
  onJump,
  showJumpButton = true,
  off,
}: HelpSearchResultRowProps) {
  const t = useTranslation();
  const open = useOpenHelpEntry();
  const title = t(entry.titleKey);
  const description = entry.titleKey === entry.descriptionKey ? null : t(entry.descriptionKey);

  return (
    <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg hover:bg-surface-hover/50 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm text-content">{title}</span>
          <KindBadge entry={entry} />
        </div>
        {off ? (
          <p className="mt-0.5 flex items-start gap-1 text-xs text-content-secondary">
            <LockIcon size="xs" className="mt-0.5 shrink-0" />
            {off.reason}
          </p>
        ) : (
          description && (
            <p className="mt-0.5 text-xs text-content-tertiary line-clamp-2">{description}</p>
          )
        )}
      </div>
      {entry.kind === 'shortcut' ? (
        <ShortcutBadge
          keys={entry.keys}
          modifier={entry.modifier}
          shift={entry.shift}
          className="shrink-0"
        />
      ) : entry.kind === 'feature' &&
        (showJumpButton || entry.target.surface.startsWith(SETTINGS_SURFACE)) ? (
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          onClick={() => {
            onJump();
            void open(entry);
          }}
        >
          {t('help.goTo')}
        </Button>
      ) : null}
    </div>
  );
}

function KindBadge({ entry }: { entry: HelpEntry }) {
  const t = useTranslation();
  const label = entry.place
    ? entry.place.map((key) => t(key)).join(' › ')
    : entry.kind === 'shortcut'
      ? t('help.kind.shortcut')
      : entry.kind === 'feature'
        ? t('help.kind.feature')
        : t('help.kind.tip');
  return (
    <span className="text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-elevated text-content-tertiary">
      {label}
    </span>
  );
}
