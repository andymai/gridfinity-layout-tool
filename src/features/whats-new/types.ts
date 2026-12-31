import type { FeatureId } from '@/core/labs';
import type { GalleryTabRequest } from '@/core/store/binExampleGallery';
import type { Locale } from '@/i18n/types';

/**
 * Entry copy lives outside the i18n key system on purpose. Routing it through
 * `en.ts` would put every announced change behind `check:i18n:values`, which
 * blocks a commit until all 14 non-English locales are filled in. Translations
 * are welcome here but never required: a missing locale falls back to English.
 */
export type LocalizedText = { en: string } & Partial<Record<Locale, string>>;

export type WhatsNewKind = 'new' | 'improved' | 'fixed';

/**
 * Destinations are a closed union rather than a route string so a two-month-old
 * entry cannot quietly point at a surface that no longer exists: removing a
 * destination breaks the exhaustive switch that resolves it.
 */
export type WhatsNewAction =
  | { kind: 'openTool'; tool: 'layout' | 'designer' | 'baseplate' }
  | { kind: 'openModal'; modal: 'baseplateLibrary' | 'print' | 'labels' }
  /** With no `tab`, the gallery opens on the tab that the maker used last. */
  | { kind: 'openModal'; modal: 'designGallery'; tab?: GalleryTabRequest }
  | { kind: 'scanTool' }
  /** Your 2026. Its label shows only while the year review is open. */
  | { kind: 'yearReview' }
  /** Its label shows only while Ask AI shows. */
  | { kind: 'askAi' };

export interface WhatsNewEntry {
  /** Stable, never reused. Doubles as the seen-marker written to localStorage. */
  id: string;
  /** ISO date (YYYY-MM-DD) the change shipped. */
  date: string;
  /**
   * Local date (YYYY-MM-DD) before which the entry does not exist for the
   * user: not in the digest, the archive, the badge or the seen marker. Lets an
   * entry ship ahead of a dated launch. List it in `latest.ts` as well.
   */
  showFrom?: string;
  title: LocalizedText;
  kind?: WhatsNewKind;
  body?: LocalizedText;
  /**
   * Promotes the entry to the digest's lead card. The digest cannot infer this:
   * `kind` and recency say nothing about whether a change is worth opening the
   * modal for, so the judgement is recorded when the entry is written.
   */
  featured?: boolean;
  /** Marks the entry as an opt-in Labs feature and points its action at Labs. */
  labs?: FeatureId;
  action?: WhatsNewAction;
}
