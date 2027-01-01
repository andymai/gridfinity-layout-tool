const DEFAULT_LOCALE = 'en';

/** `content/<locale>/home.md` is served at `/<locale>`. English has none: the app owns `/`. */
export const HOME_SLUG = 'home';

export function contentPath(slug: string, locale: string): string {
  if (slug === HOME_SLUG) {
    if (locale === DEFAULT_LOCALE) {
      throw new Error('content/home.md: an English home page would replace the app at /');
    }
    return `/${locale}`;
  }
  return locale === DEFAULT_LOCALE ? `/${slug}` : `/${locale}/${slug}`;
}

export interface ContentAlternate {
  hreflang: string;
  path: string;
}

export function contentAlternates(slug: string, locales: readonly string[]): ContentAlternate[] {
  const alternates = locales.map((locale) => ({
    hreflang: locale,
    path: contentPath(slug, locale),
  }));
  if (locales.includes(DEFAULT_LOCALE)) {
    alternates.push({ hreflang: 'x-default', path: contentPath(slug, DEFAULT_LOCALE) });
  }
  return alternates;
}
