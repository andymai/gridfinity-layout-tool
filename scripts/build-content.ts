/**
 * Build script for static content pages.
 * Converts Markdown files in content/ to HTML in public/.
 *
 * Usage: pnpm exec tsx scripts/build-content.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { marked } from 'marked';
import { composeSerpTitle, estimateTitlePx, SERP_TITLE_MAX_PX } from './serpTitle';
import { renderContentImage } from './contentImage';
import { findStaleTranslations, resolvePageLastmod } from './contentLastmod';
import type { DatedPage, PageLastmod } from './contentLastmod';
import { parseFrontmatter } from './contentFrontmatter';
import { organizationPublisher, SITE_URL } from './brandProfiles';

const CONTENT_DIR = path.join(process.cwd(), 'content');
const OUTPUT_DIR = path.join(process.cwd(), 'public');

// SERP truncation guards (see). The " | {siteName}" brand suffix is
// appended only when the composed title still fits Google's title column, so a
// title that fits keeps its brand and one that doesn't keeps its own tail
// instead of spending it on a suffix that never renders. What this guard
// catches is the remaining case: a unique title already too wide on its own,
// which only the author can shorten.
const MAX_DESCRIPTION_LEN = 155;

// Edge length of the square thumbnails in public/images/serp/, kept in sync
// with SERP_SHOT_VIEWPORT in scripts/gen-seo-images.ts.
const SERP_THUMBNAIL_PX = 1200;

const SUPPORTED_LOCALES = [
  'en',
  'de',
  'fr',
  'es',
  'pt-BR',
  'nl',
  'sv',
  'nb',
  'uk',
  'pl',
  'zh-CN',
  'cs',
  'ko',
] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

// Languages whose pages are kept in step with the English ones. The others are
// translated once and may lag, so a warning for them would only be noise.
const MAINTAINED_LOCALES: readonly Locale[] = ['de', 'nl', 'fr', 'es'];
const DEFAULT_LOCALE: Locale = 'en';

const SITE_NAME = 'Gridfinity Layout Tool';

const LOCALE_LABELS: Record<
  Locale,
  { lang: string; openTool: string; siteName: string; updated: string }
> = {
  en: { lang: 'en', openTool: 'Open Tool', siteName: SITE_NAME, updated: 'Updated' },
  de: { lang: 'de', openTool: 'Tool öffnen', siteName: SITE_NAME, updated: 'Aktualisiert' },
  fr: { lang: 'fr', openTool: 'Ouvrir l’outil', siteName: SITE_NAME, updated: 'Mis à jour le' },
  es: { lang: 'es', openTool: 'Abrir herramienta', siteName: SITE_NAME, updated: 'Actualizado' },
  'pt-BR': {
    lang: 'pt-BR',
    openTool: 'Abrir ferramenta',
    siteName: SITE_NAME,
    updated: 'Atualizado em',
  },
  nl: { lang: 'nl', openTool: 'Tool openen', siteName: SITE_NAME, updated: 'Bijgewerkt' },
  sv: { lang: 'sv', openTool: 'Öppna verktyget', siteName: SITE_NAME, updated: 'Uppdaterad' },
  nb: { lang: 'nb', openTool: 'Åpne verktøy', siteName: SITE_NAME, updated: 'Oppdatert' },
  uk: { lang: 'uk', openTool: 'Відкрити інструмент', siteName: SITE_NAME, updated: 'Оновлено' },
  pl: { lang: 'pl', openTool: 'Otwórz narzędzie', siteName: SITE_NAME, updated: 'Zaktualizowano' },
  'zh-CN': { lang: 'zh-CN', openTool: '打开工具', siteName: SITE_NAME, updated: '更新于' },
  cs: { lang: 'cs', openTool: 'Otevřít nástroj', siteName: SITE_NAME, updated: 'Aktualizováno' },
  ko: { lang: 'ko', openTool: '도구 열기', siteName: SITE_NAME, updated: '업데이트' },
};

export function renderUpdatedDate(isoDate: string | undefined, locale: Locale): string {
  if (isoDate === undefined) return '';
  const labels = LOCALE_LABELS[locale];
  const formatted = new Intl.DateTimeFormat(labels.lang, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`));
  return `<p class="content-updated">${escapeHtml(labels.updated)} <time datetime="${escapeHtml(isoDate)}">${escapeHtml(formatted)}</time></p>`;
}

export function insertAfterFirstH1(html: string, snippet: string): string {
  if (snippet === '') return html;
  const closeTag = '</h1>';
  const index = html.indexOf(closeTag);
  if (index === -1) return `${snippet}${html}`;
  const end = index + closeTag.length;
  return `${html.slice(0, end)}${snippet}${html.slice(end)}`;
}

const FAQ_HEADING: Record<Locale, string> = {
  en: 'Frequently Asked Questions',
  de: 'Häufig gestellte Fragen',
  fr: 'Questions fréquentes',
  es: 'Preguntas frecuentes',
  'pt-BR': 'Perguntas frequentes',
  nl: 'Veelgestelde vragen',
  sv: 'Vanliga frågor',
  nb: 'Ofte stilte spørsmål',
  uk: 'Часті запитання',
  pl: 'Najczęściej zadawane pytania',
  'zh-CN': '常见问题',
  cs: 'Často kladené otázky',
  ko: '자주 묻는 질문',
};

const FOOTER_COPY: Record<Locale, string> = {
  en: 'Free to use.',
  de: 'Kostenlos nutzbar.',
  fr: 'Gratuit.',
  es: 'Uso gratuito.',
  'pt-BR': 'Uso gratuito.',
  nl: 'Gratis te gebruiken.',
  sv: 'Gratis att använda.',
  nb: 'Gratis å bruke.',
  uk: 'Безкоштовно у використанні.',
  pl: 'Darmowe w użyciu.',
  'zh-CN': '免费使用。',
  cs: 'Zdarma k použití.',
  ko: '무료로 사용할 수 있어요.',
};

const OG_LOCALE: Record<Locale, string> = {
  en: 'en_US',
  de: 'de_DE',
  fr: 'fr_FR',
  es: 'es_ES',
  'pt-BR': 'pt_BR',
  nl: 'nl_NL',
  sv: 'sv_SE',
  nb: 'nb_NO',
  uk: 'uk_UA',
  pl: 'pl_PL',
  'zh-CN': 'zh_CN',
  cs: 'cs_CZ',
  ko: 'ko_KR',
};

const NATIVE_LANGUAGE: Record<Locale, string> = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  'pt-BR': 'Português (BR)',
  nl: 'Nederlands',
  sv: 'Svenska',
  nb: 'Norsk',
  uk: 'Українська',
  pl: 'Polski',
  'zh-CN': '简体中文',
  cs: 'Čeština',
  ko: '한국어',
};

const LANGUAGE_LABEL: Record<Locale, string> = {
  en: 'Language',
  de: 'Sprache',
  fr: 'Langue',
  es: 'Idioma',
  'pt-BR': 'Idioma',
  nl: 'Taal',
  sv: 'Språk',
  nb: 'Språk',
  uk: 'Мова',
  pl: 'Język',
  'zh-CN': '语言',
  cs: 'Jazyk',
  ko: '언어',
};

const FOOTER_LINKS: Record<
  Locale,
  {
    generator: string;
    whatIs: string;
    bin: string;
    baseplate: string;
    sizes: string;
    guide: string;
    toolDrawer: string;
    kitchen: string;
    drawers: string;
    calculator: string;
    cutout: string;
    software: string;
    privacy: string;
    terms: string;
  }
> = {
  en: {
    generator: 'Gridfinity Generator',
    whatIs: 'What is Gridfinity?',
    bin: 'Bin Generator',
    baseplate: 'Baseplate Generator',
    sizes: 'Sizes Reference',
    guide: 'Planning Guide',
    toolDrawer: 'Tool Drawers',
    kitchen: 'Kitchen Drawers',
    drawers: 'Drawer Sizes',
    calculator: 'Calculator',
    cutout: 'Cutout Generator',
    software: 'Software Comparison',
    privacy: 'Privacy',
    terms: 'Terms',
  },
  de: {
    generator: 'Gridfinity-Generator',
    whatIs: 'Was ist Gridfinity?',
    bin: 'Bin-Generator',
    baseplate: 'Grundplatten-Generator',
    sizes: 'Größenübersicht',
    guide: 'Planungsleitfaden',
    toolDrawer: 'Werkzeugschubladen',
    kitchen: 'Küchenschubladen',
    drawers: 'Schubladengrößen',
    calculator: 'Rechner',
    cutout: 'Ausschnitt-Generator',
    software: 'Software-Vergleich',
    privacy: 'Datenschutz',
    terms: 'Nutzungsbedingungen',
  },
  fr: {
    generator: 'Générateur Gridfinity',
    whatIs: 'Qu’est-ce que Gridfinity ?',
    bin: 'Générateur de bins',
    baseplate: 'Générateur de plaques',
    sizes: 'Référence des tailles',
    guide: 'Guide de planification',
    toolDrawer: 'Tiroirs à outils',
    kitchen: 'Tiroirs de cuisine',
    drawers: 'Tailles de tiroirs',
    calculator: 'Calculateur',
    cutout: 'Générateur de découpes',
    software: 'Comparatif logiciels',
    privacy: 'Confidentialité',
    terms: 'Conditions',
  },
  es: {
    generator: 'Generador Gridfinity',
    whatIs: '¿Qué es Gridfinity?',
    bin: 'Contenedores Gridfinity',
    baseplate: 'Generador de placas',
    sizes: 'Referencia de tamaños',
    guide: 'Guía de planificación',
    toolDrawer: 'Cajones de herramientas',
    kitchen: 'Cajones de cocina',
    drawers: 'Tamaños de cajones',
    calculator: 'Calculadora',
    cutout: 'Generador de recortes',
    software: 'Comparativa de software',
    privacy: 'Privacidad',
    terms: 'Términos',
  },
  'pt-BR': {
    generator: 'Gerador Gridfinity',
    whatIs: 'O que é Gridfinity?',
    bin: 'Gerador de bins',
    baseplate: 'Gerador de placas',
    sizes: 'Referência de tamanhos',
    guide: 'Guia de planejamento',
    toolDrawer: 'Gavetas de ferramentas',
    kitchen: 'Gavetas de cozinha',
    drawers: 'Tamanhos de gavetas',
    calculator: 'Calculadora',
    cutout: 'Gerador de recortes',
    software: 'Comparativo de softwares',
    privacy: 'Privacidade',
    terms: 'Termos',
  },
  nl: {
    generator: 'Gridfinity-generator',
    whatIs: 'Wat is Gridfinity?',
    bin: 'Bin-generator',
    baseplate: 'Bodemplaat-generator',
    sizes: 'Maatreferentie',
    guide: 'Planningsgids',
    toolDrawer: 'Gereedschapslades',
    kitchen: 'Keukenlades',
    drawers: 'Ladematen',
    calculator: 'Calculator',
    cutout: 'Uitsparingsgenerator',
    software: 'Softwarevergelijking',
    privacy: 'Privacy',
    terms: 'Voorwaarden',
  },
  sv: {
    generator: 'Gridfinity-generator',
    whatIs: 'Vad är Gridfinity?',
    bin: 'Bin-generator',
    baseplate: 'Bottenplatta-generator',
    sizes: 'Storleksreferens',
    guide: 'Planeringsguide',
    toolDrawer: 'Verktygslådor',
    kitchen: 'Kökslådor',
    drawers: 'Lådstorlekar',
    calculator: 'Kalkylator',
    cutout: 'Urtagsgenerator',
    software: 'Programjämförelse',
    privacy: 'Integritet',
    terms: 'Villkor',
  },
  nb: {
    generator: 'Gridfinity-generator',
    whatIs: 'Hva er Gridfinity?',
    bin: 'Bin-generator',
    baseplate: 'Grunnplate-generator',
    sizes: 'Størrelsesreferanse',
    guide: 'Planleggingsveiledning',
    toolDrawer: 'Verktøyskuffer',
    kitchen: 'Kjøkkenskuffer',
    drawers: 'Skuffestørrelser',
    calculator: 'Kalkulator',
    cutout: 'Utskjæringsgenerator',
    software: 'Programvaresammenligning',
    privacy: 'Personvern',
    terms: 'Vilkår',
  },
  uk: {
    generator: 'Генератор Gridfinity',
    whatIs: 'Що таке Gridfinity?',
    bin: 'Генератор bin',
    baseplate: 'Генератор основи',
    sizes: 'Довідник розмірів',
    guide: 'Посібник з планування',
    toolDrawer: 'Шухляди для інструментів',
    kitchen: 'Кухонні шухляди',
    drawers: 'Розміри шухляд',
    calculator: 'Калькулятор',
    cutout: 'Генератор вирізів',
    software: 'Порівняння програм',
    privacy: 'Конфіденційність',
    terms: 'Умови',
  },
  pl: {
    generator: 'Generator Gridfinity',
    whatIs: 'Czym jest Gridfinity?',
    bin: 'Generator Binów',
    baseplate: 'Generator płyt bazowych',
    sizes: 'Zestawienie rozmiarów',
    guide: 'Przewodnik po planowaniu',
    toolDrawer: 'Szuflady narzędziowe',
    kitchen: 'Szuflady kuchenne',
    drawers: 'Rozmiary szuflad',
    calculator: 'Kalkulator',
    cutout: 'Generator wycięć',
    software: 'Porównanie oprogramowania',
    privacy: 'Prywatność',
    terms: 'Regulamin',
  },
  'zh-CN': {
    generator: 'Gridfinity 生成器',
    whatIs: '什么是 Gridfinity？',
    bin: '收纳盒生成器',
    baseplate: '底板生成器',
    sizes: '尺寸参考',
    guide: '规划指南',
    toolDrawer: '工具抽屉',
    kitchen: '厨房抽屉',
    drawers: '抽屉尺寸',
    calculator: '计算器',
    cutout: '切口生成器',
    software: '软件对比',
    privacy: '隐私',
    terms: '条款',
  },
  cs: {
    generator: 'Generátor Gridfinity',
    whatIs: 'Co je Gridfinity?',
    bin: 'Generátor Binů',
    baseplate: 'Generátor základních desek',
    sizes: 'Přehled velikostí',
    guide: 'Průvodce plánováním',
    toolDrawer: 'Nářaďové zásuvky',
    kitchen: 'Kuchyňské zásuvky',
    drawers: 'Velikosti zásuvek',
    calculator: 'Kalkulačka',
    cutout: 'Generátor výřezů',
    software: 'Porovnání softwaru',
    privacy: 'Soukromí',
    terms: 'Podmínky',
  },
  ko: {
    generator: 'Gridfinity 생성기',
    whatIs: 'Gridfinity란?',
    bin: '수납통 생성기',
    baseplate: '베이스플레이트 생성기',
    sizes: '사이즈 참고 자료',
    guide: '플래닝 가이드',
    toolDrawer: '공구 서랍',
    kitchen: '주방 서랍',
    drawers: '서랍 크기',
    calculator: '계산기',
    cutout: '컷아웃 생성기',
    software: '소프트웨어 비교',
    privacy: '개인정보처리방침',
    terms: '이용약관',
  },
};

// Per-page OG images live at public/og/<slug>.png; locale variants share the
// English page's image. Falls back to the site-wide og-image.png when absent.
function perPageOgImage(slug: string): string | null {
  return fs.existsSync(path.join(OUTPUT_DIR, 'og', `${slug}.png`))
    ? `${SITE_URL}/og/${slug}.png`
    : null;
}

// Square thumbnail nominated to Google via `primaryImageOfPage`. Distinct from
// the OG card on purpose: Google's guidance is to keep text out of the image it
// picks for Search and Discover, and every card in public/og/ has its headline
// baked in. Locale variants share the English page's thumbnail, like OG images.
function perPageSerpImage(slug: string): string | null {
  return fs.existsSync(path.join(OUTPUT_DIR, 'images', 'serp', `${slug}.png`))
    ? `${SITE_URL}/images/serp/${slug}.png`
    : null;
}

function getUrl(slug: string, locale: Locale): string {
  return locale === DEFAULT_LOCALE ? `${SITE_URL}/${slug}` : `${SITE_URL}/${locale}/${slug}`;
}

function getOutputDir(slug: string, locale: Locale): string {
  return locale === DEFAULT_LOCALE
    ? path.join(OUTPUT_DIR, slug)
    : path.join(OUTPUT_DIR, locale, slug);
}

function localizedPath(slug: string, locale: Locale): string {
  return locale === DEFAULT_LOCALE ? `/${slug}` : `/${locale}/${slug}`;
}

let cssFilename = 'content.css';

interface FaqEntry {
  q: string;
  a: string;
}

interface BreadcrumbEntry {
  name: string;
  url: string;
}

interface HowToStep {
  name: string;
  text: string;
}

interface HowToFrontmatter {
  name?: string;
  description?: string;
  totalTime?: string;
  tools?: string[];
  supplies?: string[];
  steps?: HowToStep[];
}

interface SoftwareApplicationFrontmatter {
  name: string;
  alternateName?: string[];
  description?: string;
  applicationCategory: string;
  applicationSubCategory?: string;
  operatingSystem?: string;
  browserRequirements?: string;
  permissions?: string;
  isAccessibleForFree?: boolean;
  offers?: {
    price: string;
    priceCurrency: string;
    availability?: string;
  };
  featureList?: string[];
}

interface NavCta {
  label: string;
  href: string;
}

interface Frontmatter {
  title: string;
  description: string;
  keywords?: string;
  ogImage?: string;
  serpImage?: string;
  schema?: 'Article' | 'HowTo';
  faqs?: FaqEntry[];
  breadcrumbs?: BreadcrumbEntry[];
  howTo?: HowToFrontmatter;
  softwareApplication?: SoftwareApplicationFrontmatter;
  navCta?: NavCta;
  lastmod?: string;
}

function generateHtml(
  content: string,
  frontmatter: Frontmatter,
  slug: string,
  locale: Locale,
  availableLocales: ReadonlySet<Locale>,
  dateModified: string | undefined
): string {
  const {
    title,
    description,
    keywords,
    ogImage,
    serpImage,
    schema,
    faqs,
    breadcrumbs,
    howTo,
    softwareApplication,
    navCta,
  } = frontmatter;
  const canonicalUrl = getUrl(slug, locale);
  const image = ogImage || perPageOgImage(slug) || `${SITE_URL}/og-image.png`;
  const thumbnail = serpImage || perPageSerpImage(slug);
  const labels = LOCALE_LABELS[locale];

  const pageId = locale === DEFAULT_LOCALE ? slug : `${locale}/${slug}`;
  const serpTitle = composeSerpTitle(title, labels.siteName);
  const titlePx = Math.round(estimateTitlePx(title));
  if (titlePx > SERP_TITLE_MAX_PX) {
    console.warn(
      `⚠ ${pageId}: title ~${titlePx}px (>${SERP_TITLE_MAX_PX}) — truncates in SERPs even without the brand suffix`
    );
  }
  if (description.length > MAX_DESCRIPTION_LEN) {
    console.warn(
      `⚠ ${pageId}: description ${description.length} chars (>${MAX_DESCRIPTION_LEN}) — Google truncates ~${MAX_DESCRIPTION_LEN}`
    );
  }
  // No localized SPA root (e.g. /de/) exists — the in-app i18n auto-detects
  // browser language from the canonical English SPA at /. Linking logo/CTA
  // to /{locale}/ would 404. Same pattern as the localized privacy/terms links.
  const homeUrl = '/';
  const hreflangLinks = SUPPORTED_LOCALES.filter((l) => availableLocales.has(l))
    .map((l) => `  <link rel="alternate" hreflang="${l}" href="${getUrl(slug, l)}">`)
    .join('\n');
  const xDefaultLink = availableLocales.has(DEFAULT_LOCALE)
    ? `  <link rel="alternate" hreflang="x-default" href="${getUrl(slug, DEFAULT_LOCALE)}">`
    : '';

  const primarySchema =
    schema === 'HowTo'
      ? {
          '@context': 'https://schema.org',
          '@type': 'HowTo',
          name: howTo?.name ?? title,
          description: howTo?.description ?? description,
          image,
          url: canonicalUrl,
          ...(howTo?.totalTime ? { totalTime: howTo.totalTime } : {}),
          ...(howTo?.tools && howTo.tools.length > 0
            ? { tool: howTo.tools.map((name) => ({ '@type': 'HowToTool', name })) }
            : {}),
          ...(howTo?.supplies && howTo.supplies.length > 0
            ? {
                supply: howTo.supplies.map((name) => ({ '@type': 'HowToSupply', name })),
              }
            : {}),
          ...(howTo?.steps && howTo.steps.length > 0
            ? {
                step: howTo.steps.map((s, i) => ({
                  '@type': 'HowToStep',
                  name: s.name,
                  text: s.text,
                  position: i + 1,
                })),
              }
            : {}),
          ...(dateModified ? { dateModified } : {}),
          author: {
            '@type': 'Person',
            name: 'Andy Aragon',
          },
          publisher: organizationPublisher(),
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: title,
          description,
          image,
          url: canonicalUrl,
          ...(dateModified ? { dateModified } : {}),
          author: {
            '@type': 'Person',
            name: 'Andy Aragon',
          },
          publisher: organizationPublisher(),
        };

  const structuredDataBlocks: object[] = [primarySchema];

  // Nominate the square thumbnail for the Search result. Google treats this as
  // advisory and still drops an image it judges unrepresentative, so the markup
  // only works paired with an asset that survives a square crop.
  if (thumbnail) {
    structuredDataBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': canonicalUrl,
      url: canonicalUrl,
      name: title,
      description,
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: thumbnail,
        width: SERP_THUMBNAIL_PX,
        height: SERP_THUMBNAIL_PX,
      },
    });
  }

  if (softwareApplication) {
    const sa = softwareApplication;
    structuredDataBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: sa.name,
      ...(sa.alternateName && sa.alternateName.length > 0
        ? { alternateName: sa.alternateName }
        : {}),
      url: canonicalUrl,
      description: sa.description ?? description,
      applicationCategory: sa.applicationCategory,
      ...(sa.applicationSubCategory ? { applicationSubCategory: sa.applicationSubCategory } : {}),
      ...(sa.operatingSystem ? { operatingSystem: sa.operatingSystem } : {}),
      ...(sa.browserRequirements ? { browserRequirements: sa.browserRequirements } : {}),
      ...(sa.permissions ? { permissions: sa.permissions } : {}),
      ...(sa.isAccessibleForFree !== undefined
        ? { isAccessibleForFree: sa.isAccessibleForFree }
        : {}),
      ...(sa.offers
        ? {
            offers: {
              '@type': 'Offer',
              price: sa.offers.price,
              priceCurrency: sa.offers.priceCurrency,
              ...(sa.offers.availability ? { availability: sa.offers.availability } : {}),
            },
          }
        : {}),
      author: {
        '@type': 'Person',
        name: 'Andy Aragon',
      },
      ...(sa.featureList && sa.featureList.length > 0 ? { featureList: sa.featureList } : {}),
      // Link this SoftwareApplication back to the parent Gridfinity Layout Tool app
      // so Google can model the generator suite (bin + baseplate + planner) as
      // sub-components of one product.
      isPartOf: {
        '@type': 'SoftwareApplication',
        name: 'Gridfinity Layout Tool',
        url: SITE_URL,
      },
    });
  }

  if (breadcrumbs && breadcrumbs.length > 0) {
    structuredDataBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: crumb.url,
      })),
    });
  }

  const renderedFaqs = faqs?.map((faq) => ({
    q: faq.q,
    answerHtml: marked.parseInline(escapeHtml(faq.a)) as string,
  }));

  if (renderedFaqs && renderedFaqs.length > 0) {
    structuredDataBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: renderedFaqs.map((faq) => ({
        '@type': 'Question',
        name: faq.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answerHtml,
        },
      })),
    });
  }

  const structuredDataScripts = structuredDataBlocks
    .map(
      (block) => `  <script type="application/ld+json">
${safeJsonLd(block)}
  </script>`
    )
    .join('\n');

  const breadcrumbsHtml = renderBreadcrumbs(breadcrumbs);
  const faqsHtml = renderFaqs(renderedFaqs, locale);
  const languageSwitcherHtml = renderLanguageSwitcher(slug, locale, availableLocales);

  return `<!DOCTYPE html>
<html lang="${labels.lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(serpTitle)}</title>

  <!-- SEO Meta Tags -->
  <meta name="description" content="${escapeHtml(description)}">
  ${keywords ? `<meta name="keywords" content="${escapeHtml(keywords)}">` : ''}
  <meta name="author" content="Andy Aragon">
  <meta name="robots" content="index, follow">
  <meta name="googlebot" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">
  <meta name="bingbot" content="index, follow, max-snippet:-1, max-image-preview:large">
  <link rel="canonical" href="${canonicalUrl}">
${hreflangLinks}
${xDefaultLink}

  <!-- Open Graph / Facebook -->
  <meta property="og:type" content="article">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(serpTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${image}">
  <meta property="og:site_name" content="${labels.siteName}">
  <meta property="og:locale" content="${OG_LOCALE[locale]}">

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:url" content="${canonicalUrl}">
  <meta name="twitter:title" content="${escapeHtml(serpTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${image}">

  <!-- Structured Data -->
${structuredDataScripts}

  <!-- Fonts -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400&family=IBM+Plex+Sans:wght@400;600&display=swap" rel="stylesheet">

  <!-- Styles -->
  <link rel="stylesheet" href="/${cssFilename}">

  <!-- Favicon -->
  <link rel="icon" type="image/svg+xml" href="/icons/favicon.svg">
  <link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon-48.png">

  <!-- Mobile -->
  <meta name="theme-color" content="#0f0f12">
</head>
<body>
  <!-- Skip to content link for accessibility -->
  <a href="#main-content" class="skip-link">Skip to content</a>

  <!-- Navigation -->
  <nav class="content-nav" aria-label="Main navigation">
    <a href="${homeUrl}" class="content-nav__logo">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="7" height="7" rx="1"/>
        <rect x="14" y="3" width="7" height="7" rx="1"/>
        <rect x="3" y="14" width="7" height="7" rx="1"/>
        <rect x="14" y="14" width="7" height="7" rx="1"/>
      </svg>
      <span>${labels.siteName}</span>
    </a>
${languageSwitcherHtml}    <a href="${escapeHtml(navCta?.href ?? homeUrl)}" class="content-nav__cta">
      ${escapeHtml(navCta?.label ?? labels.openTool)}
    </a>
  </nav>

  <!-- Main Content -->
  <main id="main-content" class="content-page content-body">
${insertAfterFirstH1(`${breadcrumbsHtml}${content}`, renderUpdatedDate(dateModified, locale))}${faqsHtml}
  </main>

  <!-- Footer -->
  <footer class="content-page">
    <div class="content-footer">
      <div class="content-footer__links">
        <a href="${localizedPath('gridfinity-generator', locale)}">${escapeHtml(FOOTER_LINKS[locale].generator)}</a>
        <a href="${localizedPath('what-is-gridfinity', locale)}">${escapeHtml(FOOTER_LINKS[locale].whatIs)}</a>
        <a href="${localizedPath('gridfinity-bin-generator', locale)}">${escapeHtml(FOOTER_LINKS[locale].bin)}</a>
        <a href="${localizedPath('gridfinity-baseplate-generator', locale)}">${escapeHtml(FOOTER_LINKS[locale].baseplate)}</a>
        <a href="${localizedPath('gridfinity-sizes', locale)}">${escapeHtml(FOOTER_LINKS[locale].sizes)}</a>
        <a href="${localizedPath('guide', locale)}">${escapeHtml(FOOTER_LINKS[locale].guide)}</a>
        <a href="/gridfinity-tool-drawer">${escapeHtml(FOOTER_LINKS[locale].toolDrawer)}</a>
        <a href="/gridfinity-kitchen-drawer">${escapeHtml(FOOTER_LINKS[locale].kitchen)}</a>
        <a href="/gridfinity-drawers">${escapeHtml(FOOTER_LINKS[locale].drawers)}</a>
        <a href="/gridfinity-calculator">${escapeHtml(FOOTER_LINKS[locale].calculator)}</a>
        <a href="/gridfinity-cutout-generator">${escapeHtml(FOOTER_LINKS[locale].cutout)}</a>
        <a href="/gridfinity-software">${escapeHtml(FOOTER_LINKS[locale].software)}</a>
        <a href="/privacy">${escapeHtml(FOOTER_LINKS[locale].privacy)}</a>
        <a href="/terms">${escapeHtml(FOOTER_LINKS[locale].terms)}</a>
      </div>
      <p class="content-footer__copyright">
        © ${new Date().getFullYear()} ${labels.siteName}. ${escapeHtml(FOOTER_COPY[locale])}
      </p>
    </div>
  </footer>
</body>
</html>`;
}

/**
 * Escape HTML special characters to prevent XSS
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Safely serialize JSON-LD to prevent script tag breakout
 * Escapes < and > to their Unicode equivalents
 */
function safeJsonLd(data: object): string {
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function renderLanguageSwitcher(
  slug: string,
  currentLocale: Locale,
  availableLocales: ReadonlySet<Locale>
): string {
  const targets = SUPPORTED_LOCALES.filter((l) => availableLocales.has(l));
  if (targets.length <= 1) return '';
  const items = targets
    .map((l) => {
      const name = escapeHtml(NATIVE_LANGUAGE[l]);
      const isCurrent = l === currentLocale;
      const attrs = isCurrent ? ' aria-current="page"' : '';
      return `        <li><a href="${getUrl(slug, l)}" hreflang="${l}" lang="${LOCALE_LABELS[l].lang}"${attrs}>${name}</a></li>`;
    })
    .join('\n');
  return `    <details class="content-nav__lang">
      <summary aria-label="${escapeHtml(LANGUAGE_LABEL[currentLocale])}">${escapeHtml(NATIVE_LANGUAGE[currentLocale])}</summary>
      <ul class="content-nav__lang-list">
${items}
      </ul>
    </details>
`;
}

function renderBreadcrumbs(breadcrumbs: BreadcrumbEntry[] | undefined): string {
  if (!breadcrumbs || breadcrumbs.length === 0) return '';
  const items = breadcrumbs
    .map((crumb, index) => {
      const isLast = index === breadcrumbs.length - 1;
      const name = escapeHtml(crumb.name);
      if (isLast) {
        return `      <li class="content-breadcrumbs__item" aria-current="page">${name}</li>`;
      }
      return `      <li class="content-breadcrumbs__item"><a href="${escapeHtml(crumb.url)}">${name}</a></li>`;
    })
    .join('\n');
  return `<nav class="content-breadcrumbs" aria-label="Breadcrumb">
    <ol class="content-breadcrumbs__list">
${items}
    </ol>
  </nav>
`;
}

interface RenderedFaq {
  q: string;
  answerHtml: string;
}

function renderFaqs(faqs: RenderedFaq[] | undefined, locale: Locale): string {
  if (!faqs || faqs.length === 0) return '';
  const items = faqs
    .map(
      (faq) => `    <details class="content-faq">
      <summary class="content-faq__question">${escapeHtml(faq.q)}</summary>
      <div class="content-faq__answer">${faq.answerHtml}</div>
    </details>`
    )
    .join('\n');
  return `
  <section class="content-faqs" aria-labelledby="faq-heading">
    <h2 id="faq-heading" class="content-h2">${escapeHtml(FAQ_HEADING[locale])}</h2>
${items}
  </section>
`;
}

let imagesOnPage = 0;

function configureMarked(): void {
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        return `<h${depth} class="content-h${depth}">${text}</h${depth}>\n`;
      },
      list(token) {
        const type = token.ordered ? 'ol' : 'ul';
        const body = token.items.map((item) => this.listitem(item)).join('');
        return `<${type} class="content-list">${body}</${type}>\n`;
      },
      // `[CTA: text](url)` is our convention for the orange call-to-action button;
      // external links get target="_blank" rel="noopener" to prevent reverse tabnabbing.
      link({ href, text }) {
        const safeHref = escapeHtml(href);
        const safeText = escapeHtml(text);
        if (text.startsWith('CTA:')) {
          const ctaText = text.replace('CTA:', '').trim();
          return `<a href="${safeHref}" class="content-cta">${escapeHtml(ctaText)} &rarr;</a>`;
        }
        const isExternal = href.startsWith('http://') || href.startsWith('https://');
        if (isExternal) {
          return `<a href="${safeHref}" target="_blank" rel="noopener">${safeText}</a>`;
        }
        return `<a href="${safeHref}">${safeText}</a>`;
      },
      blockquote({ tokens }) {
        const content = this.parser.parse(tokens);
        return `<div class="content-callout">${content}</div>\n`;
      },
      // `![alt](src "WxH")`: the title slot carries intrinsic dimensions so the
      // browser reserves space before the image loads (no CLS).
      image({ href, title, text }) {
        const first = imagesOnPage === 0;
        imagesOnPage += 1;
        return renderContentImage({ href, title, alt: text, first }, (publicPath) =>
          fs.existsSync(path.join(OUTPUT_DIR, publicPath))
        );
      },
    },
  });
}

function processFile(
  filePath: string,
  slug: string,
  locale: Locale,
  availableLocales: ReadonlySet<Locale>
): PageLastmod {
  const fileContent = fs.readFileSync(filePath, 'utf-8');
  let parsed: { data: Record<string, unknown>; content: string };
  try {
    parsed = parseFrontmatter(fileContent);
  } catch (err) {
    console.error(
      `Failed to parse frontmatter in ${filePath}: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  }
  const { data, content } = parsed;
  const frontmatter = data as unknown as Frontmatter;

  if (!frontmatter.title || !frontmatter.description) {
    console.error(`Missing required frontmatter in ${filePath}`);
    process.exit(1);
  }

  if (frontmatter.softwareApplication) {
    const sa = frontmatter.softwareApplication;
    if (!sa.name || !sa.applicationCategory) {
      console.error(
        `softwareApplication in ${filePath} is missing required fields (need 'name' and 'applicationCategory')`
      );
      process.exit(1);
    }
  }

  const lastmod = resolvePageLastmod(frontmatter.lastmod, CONTENT_LASTMOD);
  if (lastmod.invalid) {
    console.warn(
      `⚠ ${path.relative(process.cwd(), filePath)}: lastmod ${JSON.stringify(frontmatter.lastmod)} is not a valid YYYY-MM-DD date; sitemap falls back to ${CONTENT_LASTMOD}`
    );
  }

  imagesOnPage = 0;
  const htmlContent = marked(content);
  const fullHtml = generateHtml(
    htmlContent as string,
    frontmatter,
    slug,
    locale,
    availableLocales,
    lastmod.own
  );

  const outputPath = getOutputDir(slug, locale);
  fs.mkdirSync(outputPath, { recursive: true });
  const outputFile = path.join(outputPath, 'index.html');
  fs.writeFileSync(outputFile, fullHtml);

  console.log(`✓ Generated ${path.relative(process.cwd(), outputFile)}`);
  return lastmod;
}

interface DiscoveredEntry {
  slug: string;
  locale: Locale;
  filePath: string;
}

function discoverContent(): DiscoveredEntry[] {
  const entries: DiscoveredEntry[] = [];

  for (const f of fs.readdirSync(CONTENT_DIR).filter((n) => n.endsWith('.md'))) {
    entries.push({
      slug: path.basename(f, '.md'),
      locale: DEFAULT_LOCALE,
      filePath: path.join(CONTENT_DIR, f),
    });
  }

  for (const locale of SUPPORTED_LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const localeDir = path.join(CONTENT_DIR, locale);
    if (!fs.existsSync(localeDir)) continue;
    for (const f of fs.readdirSync(localeDir).filter((n) => n.endsWith('.md'))) {
      entries.push({
        slug: path.basename(f, '.md'),
        locale,
        filePath: path.join(localeDir, f),
      });
    }
  }

  return entries;
}

/**
 * Hash the CSS file and copy it with a content-based filename for cache busting
 */
function processCss(): void {
  const cssSourcePath = path.join(OUTPUT_DIR, 'content.css');

  if (!fs.existsSync(cssSourcePath)) {
    console.error('content.css not found in public/');
    process.exit(1);
  }

  const cssContent = fs.readFileSync(cssSourcePath, 'utf-8');
  const hash = crypto.createHash('md5').update(cssContent).digest('hex').slice(0, 8);
  cssFilename = `content.${hash}.css`;

  const cssDestPath = path.join(OUTPUT_DIR, cssFilename);

  for (const file of fs.readdirSync(OUTPUT_DIR)) {
    if (file.startsWith('content.') && file.endsWith('.css') && file !== 'content.css') {
      fs.unlinkSync(path.join(OUTPUT_DIR, file));
    }
  }

  fs.copyFileSync(cssSourcePath, cssDestPath);
  console.log(`✓ Generated ${cssFilename}`);
}

interface SitemapPage {
  basePriority: number;
  changefreq: string;
}

// Sitemap date for `/`, APP_ROUTES, and any content page without its own
// frontmatter `lastmod`. Hardcoded (not `new Date()`) so a build does not
// advertise every URL as updated; one shared date re-dates every page it
// covers when bumped, which is why content pages carry their own.
const CONTENT_LASTMOD = '2026-10-15';

// SPA routes with their own static HTML entry (see scripts/build-route-entries.ts).
// English-only, no locale variants.
const APP_ROUTES: Record<string, SitemapPage> = {
  designer: { basePriority: 0.9, changefreq: 'monthly' },
  baseplate: { basePriority: 0.9, changefreq: 'monthly' },
  labels: { basePriority: 0.7, changefreq: 'monthly' },
  // The gallery index only. Individual designs are crawlable now, but stay out of
  // the sitemap: whether one is indexable is decided per design at request time
  // (isIndexable in api/community/page.ts) and a build-time file cannot know it.
  // Googlebot renders the gallery and follows the cards' own hrefs to reach them.
  community: { basePriority: 0.7, changefreq: 'daily' },
};

const SITEMAP_PAGES: Record<string, SitemapPage> = {
  'gridfinity-generator': { basePriority: 0.95, changefreq: 'weekly' },
  'what-is-gridfinity': { basePriority: 0.8, changefreq: 'monthly' },
  guide: { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-bin-generator': { basePriority: 0.9, changefreq: 'monthly' },
  'gridfinity-baseplate-generator': { basePriority: 0.9, changefreq: 'monthly' },
  'gridfinity-sizes': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-tool-drawer': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-kitchen-drawer': { basePriority: 0.8, changefreq: 'monthly' },
  '3d-printed-drawer-organizer': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-calculator': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-label-maker': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-cutout-generator': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-software': { basePriority: 0.7, changefreq: 'monthly' },
  'gridfinity-drawers': { basePriority: 0.8, changefreq: 'monthly' },
  'gridfinity-ikea-alex': { basePriority: 0.7, changefreq: 'monthly' },
  'gridfinity-milwaukee-packout': { basePriority: 0.7, changefreq: 'monthly' },
  'gridfinity-ikea-kallax': { basePriority: 0.7, changefreq: 'monthly' },
  'gridfinity-ikea-malm': { basePriority: 0.7, changefreq: 'monthly' },
  'gridfinity-ikea-helmer': { basePriority: 0.7, changefreq: 'monthly' },
  schema: { basePriority: 0.5, changefreq: 'monthly' },
};

function sitemapImageXml(slug: string): string {
  const image = perPageOgImage(slug);
  return image
    ? `    <image:image>\n      <image:loc>${image}</image:loc>\n    </image:image>\n`
    : '';
}

function writeSitemap(
  localesBySlug: Map<string, Set<Locale>>,
  lastmodByUrl: ReadonlyMap<string, string>
): void {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    `  <url>
    <loc>${SITE_URL}/</loc>
    <lastmod>${CONTENT_LASTMOD}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
    <image:image>
      <image:loc>${SITE_URL}/images/landing/tool-drawer-layout.png</image:loc>
      <image:title>Gridfinity Layout Tool - Design Drawer Layouts for 3D Printing</image:title>
      <image:caption>Free online tool to design Gridfinity drawer organizer layouts with drag-and-drop bin placement, multi-layer support, and 3D preview</image:caption>
    </image:image>
  </url>`,
  ];

  for (const [slug, config] of Object.entries(APP_ROUTES)) {
    out.push(`  <url>
    <loc>${SITE_URL}/${slug}</loc>
    <lastmod>${CONTENT_LASTMOD}</lastmod>
    <changefreq>${config.changefreq}</changefreq>
    <priority>${config.basePriority.toFixed(1)}</priority>
${sitemapImageXml(slug)}  </url>`);
  }

  for (const [slug, config] of Object.entries(SITEMAP_PAGES)) {
    const locales = localesBySlug.get(slug);
    if (!locales) continue;
    const sortedLocales = SUPPORTED_LOCALES.filter((l) => locales.has(l));
    const hreflang = [
      ...sortedLocales.map(
        (l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${getUrl(slug, l)}"/>`
      ),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${getUrl(slug, DEFAULT_LOCALE)}"/>`,
    ].join('\n');

    for (const locale of sortedLocales) {
      const url = getUrl(slug, locale);
      const priority =
        locale === DEFAULT_LOCALE
          ? config.basePriority.toFixed(1)
          : (config.basePriority - 0.1).toFixed(1);
      out.push(`  <url>
    <loc>${url}</loc>
    <lastmod>${lastmodByUrl.get(url) ?? CONTENT_LASTMOD}</lastmod>
    <changefreq>${config.changefreq}</changefreq>
    <priority>${priority}</priority>
${hreflang}
${locale === DEFAULT_LOCALE ? sitemapImageXml(slug) : ''}  </url>`);
    }
  }

  out.push('</urlset>');
  fs.writeFileSync(path.join(OUTPUT_DIR, 'sitemap.xml'), out.join('\n') + '\n');
  console.log(`✓ Generated sitemap.xml`);
}

function build(): void {
  console.log('Building content pages...\n');

  configureMarked();

  if (!fs.existsSync(CONTENT_DIR)) {
    console.log('No content directory found. Skipping content build.');
    return;
  }

  // processCss mutates module-level cssFilename — call before HTML generation.
  processCss();

  const entries = discoverContent();
  if (entries.length === 0) {
    console.log('No markdown files found in content/');
    return;
  }

  const localesBySlug = new Map<string, Set<Locale>>();
  for (const entry of entries) {
    let locales = localesBySlug.get(entry.slug);
    if (!locales) {
      locales = new Set<Locale>();
      localesBySlug.set(entry.slug, locales);
    }
    locales.add(entry.locale);
  }

  const lastmodByUrl = new Map<string, string>();
  const datedPages: DatedPage[] = [];
  for (const entry of entries) {
    const locales = localesBySlug.get(entry.slug) ?? new Set<Locale>();
    const lastmod = processFile(entry.filePath, entry.slug, entry.locale, locales);
    lastmodByUrl.set(getUrl(entry.slug, entry.locale), lastmod.sitemap);
    datedPages.push({ slug: entry.slug, locale: entry.locale, lastmod: lastmod.own });
  }

  writeSitemap(localesBySlug, lastmodByUrl);

  for (const stale of findStaleTranslations(datedPages, MAINTAINED_LOCALES)) {
    console.warn(
      `⚠ content/${stale.locale}/${stale.slug}.md: lastmod ${stale.lastmod} is older than the English page (${stale.sourceLastmod}); update the translation`
    );
  }

  console.log(`\n✓ Built ${entries.length} content page(s) across ${localesBySlug.size} slug(s)`);
}

if (process.argv[1]?.endsWith('build-content.ts')) build();
