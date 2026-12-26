/**
 * Serves `/community/d/<id>` with the design's own title, description and
 * social image injected into the app shell.
 *
 * Without this the route is a plain SPA rewrite, so every shared design link
 * unfurls as the generic site card and opens with the generic tab title — on a
 * surface whose whole purpose is being shared.
 *
 * The shell's `#seo-fallback` block is swapped for the design's own content too.
 * Injecting meta alone left every design page serving the homepage's planner
 * copy under an `<h1>Gridfinity Planner & Layout Tool</h1>`, so N designs were N
 * pages of identical text — which is why `/community/d/` was disallowed rather
 * than indexed. The body has to differ before crawling it is worth allowing.
 *
 * Indexing is gated per design by `isIndexable`, not by the route: a design
 * below the bar still gets its own title, preview and fallback copy (social
 * scrapers and the person who followed the link want those regardless) but
 * carries `noindex, follow`, so the crawl budget goes to designs someone has
 * actually used.
 *
 * The shell is the deployment's own built `index.html`, which `includeFiles` in
 * vercel.json ships with this function. It is not fetched from the site: the
 * bot protection answers a request from a function with a challenge that only a
 * browser can solve. The file also keeps the injected page byte-identical to
 * the real shell (CSP hashes included), and its asset names match the deployment
 * that serves it. The response is CDN-cacheable, so the common path does not run
 * this function.
 *
 * Any failure serves the unmodified shell. A design that cannot be read is a
 * reason to lose the preview, never the page: the SPA still boots and renders
 * the detail (or its own not-found state) client-side. Without the shell itself,
 * a small page sends the person to an address that vercel.json serves from the
 * static files.
 *
 * A design that is known not to be live (missing, hidden or removed) is not a
 * failure: it answers 404 with `noindex`, so a dead link is not a soft 404 that
 * crawlers fold into the homepage. The body is still the shell, so a person
 * following that link gets the SPA's own not-found state. The three cases are
 * byte-identical, or the response would reveal which designs were taken down.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { requireMethod } from '../_lib/method.js';
import { getRedis } from '../_lib/rateLimit.js';
import { logger } from '../_lib/logger.js';
import { getBaseUrl, singleParam } from '../_lib/shared.js';
import { readCommunityCards } from '../_lib/communityStore.js';
import { readCommunityDesignBlob } from '../_lib/communityStore.js';

const DESIGN_ID_REGEX = /^[a-zA-Z0-9]{12}$/;

/** Matches the og:description budget most scrapers truncate at. */
const MAX_DESCRIPTION = 200;

/**
 * Long enough that a link doing the rounds is served from the edge rather than
 * this function, short enough that renaming a design corrects itself the same
 * day. `stale-while-revalidate` keeps the slow path off the critical path.
 */
const CACHE_CONTROL = 'public, s-maxage=600, stale-while-revalidate=86400';

let shellPromise: Promise<string> | null = null;

function loadShell(): Promise<string> {
  shellPromise ??= readFile(path.join(process.cwd(), 'dist', 'index.html'), 'utf8').catch(
    (error: unknown) => {
      // Never memoise a failure: the next request should try again rather than
      // inherit a broken shell for the life of the instance.
      shellPromise = null;
      throw error;
    }
  );
  return shellPromise;
}

/**
 * The last resort when there is no shell to serve. `target` must be an address
 * that does not run this function, or the page would reload itself without end.
 */
function renderOpenAppPage(target: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${target}">
<title>Gridfinity Community</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;font-family:system-ui,sans-serif}</style>
</head>
<body>
<p>Opening the app.</p>
<p><a href="${target}">Open it now</a></p>
</body>
</html>
`;
}

export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function truncate(value: string, max: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  const cut = collapsed.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export interface DesignMeta {
  readonly id: string;
  readonly name: string;
  readonly authorName: string;
  readonly description: string;
  readonly thumbnailUrl: string;
  readonly category: string;
  /** 'assembly' for a Workshop holder; '' for a bin design. */
  readonly kind: string;
  readonly metrics: {
    readonly width: number;
    readonly depth: number;
    readonly height: number;
    readonly gridUnitMm: number;
  };
  readonly counts: {
    readonly likes: number;
    readonly remixes: number;
    readonly prints: number;
  };
  readonly featured: boolean;
}

/** Height units are a 7mm increment, independent of the 42mm grid unit. */
const HEIGHT_UNIT_MM = 7;

/**
 * The default name a layout carries before anyone renames it. These arrive in
 * bulk and describe nothing, so they never earn an indexable page — the export
 * that prompted this work already had `/l/AAd0hpIhpNak/untitled-layout` in it.
 */
const PLACEHOLDER_NAME = /^untitled\b/i;

/**
 * Whether a design earns `index, follow`.
 *
 * Two independent bars, both required. Complete metadata means the page has
 * something to say: a real name, a render to show, and real dimensions.
 * A signal of real use means someone other than the author engaged with it —
 * exports and views are excluded deliberately, since an author generates those
 * on their own design just by working on it.
 */
export function isIndexable(design: DesignMeta): boolean {
  const name = design.name.trim();
  const complete =
    name !== '' &&
    !PLACEHOLDER_NAME.test(name) &&
    design.thumbnailUrl !== '' &&
    design.metrics.width > 0 &&
    design.metrics.depth > 0 &&
    design.metrics.height > 0;
  const used =
    design.featured ||
    design.counts.likes > 0 ||
    design.counts.prints > 0 ||
    design.counts.remixes > 0;
  return complete && used;
}

/** Grid footprint in whole units, from the millimetre size and the grid pitch. */
function gridFootprint(metrics: DesignMeta['metrics']): string | null {
  const { width, depth, height, gridUnitMm } = metrics;
  if (gridUnitMm <= 0 || width <= 0 || depth <= 0) return null;
  const w = Math.round(width / gridUnitMm);
  const d = Math.round(depth / gridUnitMm);
  if (w < 1 || d < 1) return null;
  const u = Math.round(height / HEIGHT_UNIT_MM);
  return u >= 1 ? `${w}×${d} at ${u}U` : `${w}×${d}`;
}

/**
 * The design's own crawlable copy, replacing the homepage planner text.
 *
 * Written for someone who arrived on this page cold: what the design is, how
 * big it is in both unit systems, and where to go next. The dimensions are the
 * part a snippet cannot summarise away.
 */
/** 'bin design' vs 'Workshop holder design' — the only copy that differs by kind. */
function designNoun(design: Pick<DesignMeta, 'kind'>): string {
  return design.kind === 'assembly' ? 'Workshop holder design' : 'bin design';
}

export function renderDesignFallback(design: DesignMeta, url: string): string {
  const name = escapeAttr(design.name.trim() === '' ? 'Untitled design' : design.name);
  const author = escapeAttr(design.authorName);
  const { width, depth, height } = design.metrics;
  const footprint = gridFootprint(design.metrics);
  const mm = width > 0 && depth > 0 ? `${width}mm × ${depth}mm × ${height}mm` : null;

  const facts: string[] = [];
  if (footprint !== null) facts.push(`<li>Grid footprint: ${footprint}</li>`);
  if (mm !== null) facts.push(`<li>Size: ${mm}</li>`);
  if (design.category !== '') facts.push(`<li>Category: ${escapeAttr(design.category)}</li>`);
  if (design.counts.prints > 0) facts.push(`<li>Print reports: ${design.counts.prints}</li>`);
  if (design.counts.remixes > 0) facts.push(`<li>Remixes: ${design.counts.remixes}</li>`);

  // Mirrors the shell: the block is display:none, and this is what reveals it
  // when JS is off. Dropping it would hide the fallback from the only visitors
  // who actually read it.
  const parts = [
    '    <noscript><style>#seo-fallback{display:block!important}</style></noscript>',
    `        <h1>${name}</h1>`,
  ];
  parts.push(
    `        <p>A Gridfinity ${designNoun(design)} shared by ${author}, free to remix and print under CC BY 4.0.</p>`
  );
  if (design.description.trim() !== '') {
    parts.push(`        <p>${escapeAttr(truncate(design.description, 600))}</p>`);
  }
  if (design.thumbnailUrl !== '') {
    parts.push(
      `        <img src="${escapeAttr(design.thumbnailUrl)}" alt="${name}, a Gridfinity ${designNoun(design)} by ${author}" width="384" height="384">`
    );
  }
  if (facts.length > 0) {
    parts.push(
      '        <h2>Design details</h2>',
      `        <ul>\n${facts.map((f) => `          ${f}`).join('\n')}\n        </ul>`
    );
  }
  parts.push(
    '        <p>',
    `          <a href="${escapeAttr(url)}">Open this design</a> ·`,
    '          <a href="/community">All community designs</a> ·',
    '          <a href="/designer">Bin Designer</a> ·',
    '          <a href="/gridfinity-sizes">Sizes Reference</a> ·',
    '          <a href="/">Layout Planner</a>',
    '        </p>'
  );
  return `\n${parts.join('\n')}\n      `;
}

/**
 * Schema for an indexable design. `CreativeWork` rather than `Product`: there
 * is no price, no offer and nothing for sale, and claiming otherwise invites a
 * structured-data penalty rather than a rich result.
 */
export function designJsonLd(design: DesignMeta, url: string): string {
  const graph: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    '@id': url,
    url,
    name: design.name,
    author: { '@type': 'Person', name: design.authorName },
    license: 'https://creativecommons.org/licenses/by/4.0/',
    isAccessibleForFree: true,
    inLanguage: 'en',
  };
  if (design.description.trim() !== '') {
    graph.description = truncate(design.description, MAX_DESCRIPTION);
  }
  if (design.thumbnailUrl !== '') graph.image = design.thumbnailUrl;
  if (design.category !== '') graph.genre = design.category;
  if (design.counts.likes > 0) {
    graph.interactionStatistic = {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/LikeAction',
      userInteractionCount: design.counts.likes,
    };
  }
  // A design name is user text, and inside a <script> block HTML escaping does
  // not apply — only the literal `</script>` matters, so a name containing one
  // would close the element and everything after it becomes markup. Escaping
  // `<` as \u003c is still valid JSON and leaves no way out of the block.
  return `<script type="application/ld+json">${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>`;
}

/**
 * Replaces a tag only when the shell has exactly one of it. A shell that
 * changed shape should lose the injection, not gain a second conflicting tag —
 * two og:title tags are worse than the generic one.
 */
function replaceOne(html: string, pattern: RegExp, replacement: string): string {
  const matches = html.match(new RegExp(pattern.source, 'g'));
  if (matches === null || matches.length !== 1) return html;
  return html.replace(pattern, () => replacement);
}

/**
 * Sets every robots directive in the shell, not just the generic one: a
 * bot-specific `googlebot`/`bingbot` meta OVERRIDES `robots` for that crawler,
 * so leaving those at index would let exactly the two crawlers that matter
 * index a page meant to be excluded. No-ops if the shell drops them, since
 * replaceOne leaves a pattern it cannot find alone.
 */
function setRobots(html: string, content: string): string {
  let out = html;
  for (const bot of ['robots', 'googlebot', 'bingbot']) {
    out = replaceOne(
      out,
      new RegExp(`<meta name="${bot}" content="[^"]*">`),
      `<meta name="${bot}" content="${content}">`
    );
  }
  return out;
}

/**
 * Swaps the SEO fallback's contents, finding the block's end by balancing
 * nested `<div>`s rather than assuming the first `</div>` closes it.
 *
 * Matching to the first close silently truncates the element the moment the
 * shell grows a wrapper inside the block, and every design page would then
 * serve malformed markup — a single-match guard does not catch it, because the
 * truncated form still matches exactly once. The opening tag is left in place
 * rather than rebuilt, so the inline `display:none` the shell depends on
 * survives verbatim.
 *
 * Returns the html untouched when the block, or a balanced close for it, is
 * missing: a shell that changed shape should lose the injection, never be
 * corrupted by it.
 */
function replaceFallbackContent(html: string, inner: string): string {
  const open = /<div id="seo-fallback"[^>]*>/.exec(html);
  if (open === null) return html;
  const contentStart = open.index + open[0].length;
  const divTag = /<div\b[^>]*>|<\/div\s*>/gi;
  divTag.lastIndex = contentStart;
  let depth = 1;
  for (let match = divTag.exec(html); match !== null; match = divTag.exec(html)) {
    depth += match[0].startsWith('</') ? -1 : 1;
    if (depth === 0) {
      return `${html.slice(0, contentStart)}${inner}${html.slice(match.index)}`;
    }
  }
  return html;
}

export function injectDesignMeta(shell: string, design: DesignMeta, siteUrl: string): string {
  const url = `${siteUrl}/community/d/${design.id}`;
  const title = `${design.name} by ${design.authorName} — Gridfinity Community`;
  const description =
    design.description.trim() === ''
      ? `A Gridfinity ${designNoun(design)} shared by ${design.authorName}, free to remix and print.`
      : truncate(design.description, MAX_DESCRIPTION);

  let html = shell;
  html = replaceOne(html, /<title>[^<]*<\/title>/, `<title>${escapeAttr(title)}</title>`);
  html = replaceOne(
    html,
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${escapeAttr(description)}">`
  );
  html = replaceOne(
    html,
    /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${escapeAttr(url)}">`
  );
  // English-only pages self-reference, as the static route and content pages
  // do. Left at `/`, they would declare the homepage this page's English version.
  for (const lang of ['en', 'x-default']) {
    html = replaceOne(
      html,
      new RegExp(`<link rel="alternate" hreflang="${lang}" href="[^"]*">`),
      `<link rel="alternate" hreflang="${lang}" href="${escapeAttr(url)}">`
    );
  }

  const swaps: Array<[string, string]> = [
    ['og:url', url],
    ['og:title', title],
    ['og:description', description],
    ['og:type', 'article'],
  ];
  // Only when the design has one: an og:image pointing at nothing unfurls
  // worse than no og:image, which falls back to the site default.
  if (design.thumbnailUrl !== '') {
    swaps.push(['og:image', design.thumbnailUrl]);
    swaps.push(['og:image:alt', `${design.name}, a Gridfinity ${designNoun(design)}`]);
    // The shell declares the site card's 1200x630. A design's image is a 384px
    // square render, or a promoted print photo of some other shape entirely,
    // so the inherited dimensions would have scrapers reserve a box the image
    // does not fill. Dropping them lets each one measure the real thing.
    html = html
      .replace(/<meta property="og:image:width" content="[^"]*">\s*/, '')
      .replace(/<meta property="og:image:height" content="[^"]*">\s*/, '');
  }

  for (const [property, value] of swaps) {
    html = replaceOne(
      html,
      new RegExp(`<meta property="${property}" content="[^"]*">`),
      `<meta property="${property}" content="${escapeAttr(value)}">`
    );
  }

  const indexable = isIndexable(design);
  if (!indexable) {
    html = setRobots(html, 'noindex, follow');
  }

  html = replaceFallbackContent(html, renderDesignFallback(design, url));

  // The shell's structured data describes the homepage (its FAQ, its how-to,
  // the app itself). Schema has to match what the page shows, so none of it
  // survives onto a design page, indexable or not.
  html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '');

  // Schema only for pages Google is allowed to keep. Advertising structured
  // data on a noindex page spends nothing and claims something.
  if (indexable) {
    html = replaceOne(html, /<\/head>/, `${designJsonLd(design, url)}</head>`);
  }
  return html;
}

async function readDesignMeta(redis: Redis, designId: string): Promise<DesignMeta | null> {
  const card = (await readCommunityCards(redis, [designId]))[0] ?? null;
  // Hidden and removed designs read as missing: a moderated design must not
  // keep unfurling its name and picture from every link that points at it.
  if (card === null || card.status !== 'live') return null;
  const record = await readCommunityDesignBlob(designId);
  return {
    id: designId,
    name: card.name,
    authorName: card.authorName,
    description: record?.description ?? '',
    thumbnailUrl: card.thumbnailUrl,
    category: card.category,
    kind: card.kind ?? '',
    // The stored record is flat; the API's nested `metrics`/`counts` shape is
    // assembled elsewhere. `prints` is optional in the record for fixture
    // ergonomics, so it needs the default here.
    metrics: {
      width: card.width,
      depth: card.depth,
      height: card.height,
      gridUnitMm: card.gridUnitMm,
    },
    counts: {
      likes: card.likes,
      remixes: card.remixes,
      prints: card.prints ?? 0,
    },
    featured: card.featured,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['GET'])) return;

  const id = singleParam(req.query.id);
  const designId = id !== undefined && DESIGN_ID_REGEX.test(id) ? id : null;

  let shell: string;
  try {
    shell = await loadShell();
  } catch (error) {
    logger.error('community page shell load failed', { error: String(error) });
    const target = designId === null ? '/community' : `/community/d/${designId}?shell=static`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    // A 5xx tells a crawler to come back; a 200 with noindex would drop the design.
    res.status(503).send(renderOpenAppPage(target));
    return;
  }

  const send = (status: number, html: string): void => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', CACHE_CONTROL);
    res.status(status).send(html);
  };
  const sendNotFound = (): void => send(404, setRobots(shell, 'noindex'));

  if (designId === null) {
    sendNotFound();
    return;
  }

  try {
    // getRedis throws on a malformed REDIS_URL, so it stays inside the try.
    const redis = getRedis();
    if (!redis) {
      // Without Redis a live design cannot be told from a missing one, and a
      // 404 here would drop every design from the index for the outage.
      send(200, shell);
      return;
    }
    const design = await readDesignMeta(redis, designId);
    if (design === null) {
      sendNotFound();
      return;
    }
    send(200, injectDesignMeta(shell, design, getBaseUrl()));
  } catch (error) {
    logger.error('community page meta injection failed', { designId, error: String(error) });
    send(200, shell);
  }
}
