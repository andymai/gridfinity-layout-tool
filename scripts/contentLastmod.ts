const LASTMOD_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface PageLastmod {
  own: string | undefined;
  sitemap: string;
  invalid: boolean;
}

function isLastmodDate(value: unknown): value is string {
  if (typeof value !== 'string' || !LASTMOD_RE.test(value)) return false;
  // Date rolls an impossible day like 2026-02-30 over into March instead of
  // rejecting it, so only a round trip back to the same string proves it real.
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function resolvePageLastmod(value: unknown, fallback: string): PageLastmod {
  if (isLastmodDate(value)) return { own: value, sitemap: value, invalid: false };
  return { own: undefined, sitemap: fallback, invalid: value !== undefined };
}

export interface DatedPage {
  slug: string;
  locale: string;
  lastmod: string;
}

export interface StaleTranslation extends DatedPage {
  sourceLastmod: string;
}

export function findStaleTranslations(
  pages: readonly DatedPage[],
  watchedLocales: readonly string[]
): StaleTranslation[] {
  const sourceLastmodBySlug = new Map<string, string>();
  for (const page of pages) {
    if (page.locale === 'en') sourceLastmodBySlug.set(page.slug, page.lastmod);
  }

  const stale: StaleTranslation[] = [];
  for (const page of pages) {
    if (!watchedLocales.includes(page.locale)) continue;
    const sourceLastmod = sourceLastmodBySlug.get(page.slug);
    if (sourceLastmod !== undefined && page.lastmod < sourceLastmod) {
      stale.push({ ...page, sourceLastmod });
    }
  }
  return stale;
}
