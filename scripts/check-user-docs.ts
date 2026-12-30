/**
 * Drift guards for the user docs in apps/docs.
 *
 *   tsx scripts/check-user-docs.ts            fail on any problem (pre-commit, CI test)
 *   tsx scripts/check-user-docs.ts --staged   warn about docs whose sources are staged
 *   tsx scripts/check-user-docs.ts --stale    list docs whose sources changed after them
 *   tsx scripts/check-user-docs.ts --pr       fail a feat PR that changes no docs (CI; reads
 *                                             PR_TITLE, PR_BODY, PR_BASE, PR_HEAD_REF)
 *   tsx scripts/check-user-docs.ts --backlog --base=<ref>
 *                                             fail a change that adds an undocumented control to
 *                                             the backlog (CI)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseFrontmatter } from './contentFrontmatter';
import { CONTENT_LOCALES } from './contentRoutes';
import { MALFORMED_UI_TAG, UI_TAG, resolveUiLabel } from '../apps/docs/.vitepress/uiLabels';
import { appTools, nav, sidebar } from '../apps/docs/.vitepress/navigation';
import { DOCS_SECTIONS } from '../src/shared/constants/docsSections';
import {
  addedToBacklog,
  checkControlLabels,
  controlLabelKeys,
  undocumentedLabels,
} from './userDocsLabels';
import type { LabelAllowlist } from './userDocsLabels';
import labelAllowlist from './user-docs-label-allowlist.json' with { type: 'json' };
import coverageAllowlist from './user-docs-coverage-allowlist.json' with { type: 'json' };

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = 'apps/docs';
const FEATURES_DIR = 'src/features';
const LABEL_ALLOWLIST = 'scripts/user-docs-label-allowlist.json';
const COVERAGE_ALLOWLIST = 'scripts/user-docs-coverage-allowlist.json';
const APP_ORIGIN = 'https://gridfinitylayouttool.com';
const APP_ROUTES = new Set([
  '/',
  '/designer',
  '/baseplate',
  '/community',
  '/supporters',
  '/labels',
]);
const LOCALES: ReadonlySet<string> = new Set(CONTENT_LOCALES);
const SCREENSHOT_TAG = /<Screenshot\s[^>]*\bid="([^"]+)"/g;
const APP_LINK = /https:\/\/gridfinitylayouttool\.com(\/[^\s)"'#?]*)?/g;
const URL_SCHEME = /^[a-zA-Z][\w+.-]*:/;
export const DOC_LINK =
  /\]\(((?:\.{1,2}\/|\/(?!\/)|(?![a-zA-Z][\w+.-]*:)[\w-])[^)\s]*|#[^)\s]+)\)/g;

export interface DocPage {
  readonly file: string;
  readonly data: Record<string, unknown>;
  readonly body: string;
}

interface StagedSource {
  readonly page: string;
  readonly source: string;
}

export function readDocPages(): DocPage[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'public')
        continue;
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.md')) files.push(rel);
    }
  };
  walk(DOCS_DIR);
  return files.sort().map((file) => {
    const { data, content } = parseFrontmatter(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    return { file, data, body: content };
  });
}

export function pageLink(file: string): string {
  return `/${file.slice(DOCS_DIR.length + 1).replace(/\.md$/, '')}`;
}

function sidebarLinks(): string[] {
  return sidebar.flatMap((group) => (group.items ?? []).map((item) => item.link ?? ''));
}

function pageSources(page: DocPage): string[] {
  const sources = page.data.sources;
  return Array.isArray(sources) ? sources.filter((s): s is string => typeof s === 'string') : [];
}

function frontmatterLinks(data: unknown): string[] {
  if (Array.isArray(data)) return data.flatMap(frontmatterLinks);
  if (typeof data !== 'object' || data === null) return [];
  return Object.entries(data).flatMap(([key, value]) =>
    key === 'link' && typeof value === 'string' ? [value] : frontmatterLinks(value)
  );
}

function isAppUrl(link: string): boolean {
  return URL.canParse(link) && new URL(link).origin === APP_ORIGIN;
}

export function checkAppLink(url: string, exists: (rel: string) => boolean): string | null {
  const route = new URL(url).pathname.replace(/\/$/, '') || '/';
  if (route === '/docs' || route.startsWith('/docs/'))
    return `${url}: link to another docs page with a relative link`;
  if (APP_ROUTES.has(route)) return null;
  // Content pages are checked by source file, not by the rewrite list: some,
  // like `/schema`, are served as a static folder and never get a rewrite.
  const segments = route.slice(1).split('/');
  const isContentRoute =
    segments.length === 1 || (segments.length === 2 && LOCALES.has(segments[0]));
  if (isContentRoute && exists(`content${route}.md`)) return null;
  if (exists(`public${route}`)) return null;
  // An endpoint that a page names, such as the MCP server's address.
  if (route.startsWith('/api/') && exists(`${route.slice(1)}.ts`)) return null;
  return `${url}: no such page in the app`;
}

export function checkPage(page: DocPage, exists: (rel: string) => boolean): string[] {
  const problems: string[] = [];
  const at = (msg: string): string => `${page.file}: ${msg}`;

  for (const field of ['title', 'description']) {
    const value = page.data[field];
    if (typeof value !== 'string' || value === '')
      problems.push(at(`frontmatter needs a "${field}"`));
  }
  const sources = pageSources(page);
  if (sources.length === 0)
    problems.push(at('frontmatter needs "sources": the code paths this page describes'));
  for (const source of sources) {
    if (!exists(source)) problems.push(at(`source "${source}" does not exist`));
  }

  for (const [, key] of page.body.matchAll(UI_TAG)) {
    const label = resolveUiLabel(key);
    if (!label.ok) problems.push(at(label.reason));
  }
  if (MALFORMED_UI_TAG.test(page.body.replace(UI_TAG, '')))
    problems.push(at('malformed <Ui> tag: write <Ui k="the.key" />'));
  const appLinks = [
    ...[...page.body.matchAll(APP_LINK)].map(([url]) => url),
    ...frontmatterLinks(page.data).filter(isAppUrl),
  ];
  for (const url of appLinks) {
    const problem = checkAppLink(url, exists);
    if (problem) problems.push(at(problem));
  }
  return problems;
}

// A starter question shows as a button, so it stays short.
export const MAX_QUESTION_LENGTH = 70;

export function checkStarterQuestions(pages: readonly DocPage[]): string[] {
  const problems: string[] = [];
  const firstPage = new Map<string, string>();
  for (const page of pages) {
    const value: unknown = page.data.questions;
    const questions: unknown[] = Array.isArray(value) ? value : [];
    if (questions.length !== 3 || !questions.every((q) => typeof q === 'string' && q.trim())) {
      problems.push(
        `${page.file}: frontmatter needs "questions": three starter questions that the page answers`
      );
      continue;
    }
    for (const question of questions as string[]) {
      if (!question.endsWith('?') || question.length > MAX_QUESTION_LENGTH)
        problems.push(
          `${page.file}: "${question}" must end with "?" and have ${MAX_QUESTION_LENGTH} characters or fewer`
        );
      const other = firstPage.get(question);
      if (other) problems.push(`${page.file}: "${question}" is also a question on ${other}`);
      else firstPage.set(question, page.file);
    }
  }
  return problems;
}

export function checkSidebar(files: readonly string[], links: readonly string[]): string[] {
  const problems: string[] = [];
  const pages = new Set(files.map(pageLink));
  const linked = new Set(links.map((link) => link.replace(/\/$/, '/index')));
  for (const link of linked) {
    if (!pages.has(link)) problems.push(`sidebar: "${link}" has no page`);
  }
  for (const page of pages) {
    if (!linked.has(page)) problems.push(`sidebar: page "${page}" is not in the sidebar`);
  }
  return problems;
}

const DIAGRAM_TAG = /<Diagram\s[^>]*\bid="([^"]+)"/g;
const DIAGRAMS_DIR = `${DOCS_DIR}/diagrams`;

/** Each `<Diagram>` needs its drawing, and each drawing a page that shows it. */
export function checkDiagrams(pages: readonly DocPage[], files: readonly string[]): string[] {
  const used = new Set<string>();
  const problems: string[] = [];
  for (const page of pages) {
    for (const [, id] of page.body.matchAll(DIAGRAM_TAG)) {
      used.add(id);
      if (!files.includes(`${id}.svg`))
        problems.push(`${page.file}: <Diagram id="${id}"> has no ${DIAGRAMS_DIR}/${id}.svg`);
    }
  }
  for (const file of files) {
    if (!used.has(file.replace(/\.svg$/, '')))
      problems.push(`${DIAGRAMS_DIR}/${file}: fills no <Diagram> on any page`);
  }
  return problems;
}

export function checkScreenshotIds(pages: readonly DocPage[]): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];
  for (const page of pages) {
    for (const [, id] of page.body.matchAll(SCREENSHOT_TAG)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
        problems.push(`${page.file}: screenshot id "${id}" must be kebab-case`);
      const first = seen.get(id);
      if (first) problems.push(`${page.file}: screenshot id "${id}" is also used in ${first}`);
      else seen.set(id, page.file);
    }
  }
  return problems;
}

const MEDIA_DIR = `${DOCS_DIR}/media`;

export interface MediaEntry {
  kind: 'still' | 'clip';
  width: number;
  height: number;
}

/** Each capture's `<id>.json`, by id. */
export function readManifest(): Record<string, MediaEntry> {
  return Object.fromEntries(
    mediaDirFiles()
      .filter((f) => f.endsWith('.json'))
      .map((f) => [
        f.slice(0, -'.json'.length),
        JSON.parse(fs.readFileSync(path.join(ROOT, MEDIA_DIR, f), 'utf8')) as MediaEntry,
      ])
  );
}

/** The media files `scripts/docs-capture` writes for one entry, beside its `<id>.json`. */
export function mediaFiles(id: string, entry: MediaEntry): string[] {
  const exts = entry.kind === 'clip' ? ['webp', 'mp4'] : ['webp'];
  return ['light', 'dark'].flatMap((theme) => exts.map((ext) => `${id}.${theme}.${ext}`));
}

/**
 * Media must stay in step with the pages: each capture fills a `<Screenshot>`
 * on some page and has both themes on disk, and every file belongs to a
 * capture, or nothing would ever show or replace it.
 */
export function checkMedia(
  pages: readonly DocPage[],
  manifest: Record<string, MediaEntry>,
  files: readonly string[]
): string[] {
  const used = new Set(
    pages.flatMap((p) => [...p.body.matchAll(SCREENSHOT_TAG)].map(([, id]) => id))
  );
  const present = new Set(files);
  const owned = new Set<string>();
  const problems: string[] = [];
  for (const [id, entry] of Object.entries(manifest)) {
    const json = `${MEDIA_DIR}/${id}.json`;
    owned.add(`${id}.json`);
    if (!used.has(id)) problems.push(`${json}: fills no <Screenshot> on any page`);
    const kind: string = entry.kind;
    if (kind !== 'still' && kind !== 'clip')
      problems.push(`${json}: kind "${kind}" is not still or clip`);
    if (!(entry.width > 0 && entry.height > 0))
      problems.push(`${json}: needs a positive width and height`);
    for (const file of mediaFiles(id, entry)) {
      owned.add(file);
      if (!present.has(file)) problems.push(`${MEDIA_DIR}: ${file} is missing for "${id}"`);
    }
  }
  for (const file of files) {
    if (!owned.has(file)) problems.push(`${MEDIA_DIR}: ${file} belongs to no capture`);
  }
  return problems;
}

// oxlint-disable-next-line no-control-regex -- VitePress's slugify strips control characters, and the anchors must match its build
const CONTROL_CHARS = /[\u0000-\u001f]/g;

// VitePress's own slugify (vitepress/dist/node, `slugify`), so anchors match the build.
function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(CONTROL_CHARS, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

// VitePress builds a heading id from every token but HTML and emoji, so a tag
// drops out of the id while the text inside it stays, and a `<Ui>` label adds
// nothing. A character scan, not a regex, keeps CodeQL from reading this as
// HTML sanitizing.
function stripTags(text: string): string {
  let out = '';
  let inTag = false;
  for (const ch of text) {
    if (ch === '<') inTag = true;
    else if (ch === '>' && inTag) inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}

export interface DocHeading {
  /** The heading's line in the body, from 0. */
  readonly line: number;
  readonly depth: number;
  readonly text: string;
  readonly anchor: string;
}

export function headingList(body: string): DocHeading[] {
  const headings: DocHeading[] = [];
  const anchors = new Set<string>();
  let inFence = false;
  body.split('\n').forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const heading = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (!heading) return;
    const custom = /\{#([^}]+)\}$/.exec(heading[2]);
    const base = custom
      ? custom[1]
      : slugify(
          stripTags(heading[2])
            .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1')
            .replace(/`/g, '')
        );
    let slug = base;
    for (let i = 1; anchors.has(slug); i++) slug = `${base}-${i}`;
    anchors.add(slug);
    headings.push({ line: index, depth: heading[1].length, text: heading[2], anchor: slug });
  });
  return headings;
}

export const RECOMMENDATION_PAGE = `${DOCS_DIR}/concepts/choose-a-bin.md`;
export const RECOMMENDATION_PARTS: readonly string[] = [
  'Height',
  'Stacking lip',
  'Footprint',
  'Lifting things out',
  'Why',
  'When to differ',
];
export const GLANCE_SECTION = 'Recommendations at a glance';
const GENERAL_SECTIONS: ReadonlySet<string> = new Set([
  'Start with these rules',
  GLANCE_SECTION,
  'Next steps',
]);
const PART_LABEL = /^\*\*([^*]+)\*\*/;
const TABLE_ROW = /^\s*\|/;
const ROW_LINK = /^\s*\|\s*\[[^\]]*\]\(#([^)\s]+)\)/;

function glanceProblems(
  page: DocPage,
  rows: readonly string[] | null,
  items: readonly DocHeading[]
): string[] {
  if (!rows)
    return [
      `${page.file}: needs a section "${GLANCE_SECTION}" with a table row for each item section`,
    ];
  const itemAnchors = new Set(items.map((item) => item.anchor));
  const linked = new Set<string>();
  const problems: string[] = [];
  for (const row of rows) {
    const anchor = ROW_LINK.exec(row)?.[1];
    if (anchor && itemAnchors.has(anchor)) linked.add(anchor);
    else
      problems.push(
        `${page.file}: the row "${row.trim()}" in "${GLANCE_SECTION}" links to no item section`
      );
  }
  for (const item of items) {
    if (!linked.has(item.anchor))
      problems.push(
        `${page.file}: section "${item.text}" has no row in "${GLANCE_SECTION}"; add a row that links to #${item.anchor}`
      );
  }
  return problems;
}

export function checkRecommendations(page: DocPage): string[] {
  const lines = page.body.split('\n');
  const sections = headingList(page.body).filter((heading) => heading.depth <= 2);
  const problems: string[] = [];
  const items: DocHeading[] = [];
  let rows: string[] | null = null;
  sections.forEach((heading, index) => {
    if (heading.depth !== 2) return;
    const end = sections[index + 1]?.line ?? lines.length;
    const content = lines.slice(heading.line + 1, end);
    if (heading.text === GLANCE_SECTION) {
      rows = content.filter((line) => TABLE_ROW.test(line)).slice(2);
      return;
    }
    if (GENERAL_SECTIONS.has(heading.text)) return;
    items.push(heading);
    const parts = content.flatMap((line) => PART_LABEL.exec(line)?.[1] ?? []);
    if (parts.join('|') !== RECOMMENDATION_PARTS.join('|'))
      problems.push(
        `${page.file}: section "${heading.text}" needs the parts ${RECOMMENDATION_PARTS.join(', ')}, each as a bold label at the start of a line, in this order; it has ${parts.join(', ') || 'none'}`
      );
  });
  return [...problems, ...glanceProblems(page, rows, items)];
}

export function headingAnchors(body: string): Set<string> {
  return new Set(headingList(body).map((heading) => heading.anchor));
}

export function resolveDocLink(fromLink: string, target: string): string {
  if (!target) return fromLink;
  const joined = target.startsWith('/')
    ? target
    : path.posix.join(path.posix.dirname(fromLink), target);
  return joined.replace(/\.md$/, '').replace(/\/$/, '/index');
}

/**
 * Links between docs pages must reach a page, and a `#hash` one of its headings.
 * A link to any other file (an image, a download) must reach a file: `/x.png`
 * is served from `public/`, a relative one sits next to the page.
 */
export function checkDocLinks(
  pages: readonly DocPage[],
  exists: (rel: string) => boolean
): string[] {
  const anchorsByLink = new Map(pages.map((p) => [pageLink(p.file), headingAnchors(p.body)]));
  const problems: string[] = [];
  for (const page of pages) {
    const self = pageLink(page.file);
    const links = [
      ...[...page.body.matchAll(DOC_LINK)].map(([, link]) => link),
      ...frontmatterLinks(page.data).filter((link) => !URL_SCHEME.test(link)),
    ];
    for (const link of links) {
      const [target, hash = ''] = link.split('#');
      // The root is served at `/docs`, with no trailing slash, so a relative
      // link there resolves against `/` and leaves the docs.
      if (self === '/index' && target && !target.startsWith('/')) {
        problems.push(`${page.file}: link "${link}" must start with "/" on the docs root`);
        continue;
      }
      const ext = path.posix.extname(target);
      if (ext && ext !== '.md') {
        const file = target.startsWith('/')
          ? `${DOCS_DIR}/public${target}`
          : path.posix.join(path.posix.dirname(page.file), target);
        if (!exists(file)) problems.push(`${page.file}: link "${link}" has no file ${file}`);
        continue;
      }
      const anchors = anchorsByLink.get(resolveDocLink(self, target));
      if (!anchors) problems.push(`${page.file}: link "${link}" has no page`);
      else if (hash && !anchors.has(slugify(decodeURI(hash))))
        problems.push(`${page.file}: link "${link}" has no heading "#${hash}"`);
    }
  }
  return problems;
}

// The top nav lives in the VitePress config, outside any page, so its links
// are checked as if they were one more page's frontmatter.
const NAV_LINKS: DocPage = {
  file: `${DOCS_DIR}/.vitepress/navigation.ts`,
  data: { nav, appTools },
  body: '',
};

// The app's panel headers link into the docs, so their targets are checked as
// one more page's links. Every link is absolute, so the file only names the map.
const APP_HELP_LINKS: DocPage = {
  file: 'src/shared/constants/docsSections.ts',
  data: { sections: Object.values(DOCS_SECTIONS).map((link) => ({ link })) },
  body: '',
};

function mediaDirFiles(): string[] {
  const dir = path.join(ROOT, MEDIA_DIR);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

export function sliceNames(entries: readonly { name: string; isDirectory(): boolean }[]): string[] {
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

function citingPage(slice: string, pages: readonly DocPage[]): string | undefined {
  const dir = `${FEATURES_DIR}/${slice}`;
  return pages.find((page) =>
    pageSources(page).some((source) => source === dir || source.startsWith(`${dir}/`))
  )?.file;
}

/**
 * A new feature slice has no page that names it, so the source-based warnings
 * never fire for it.
 */
export function checkFeatureCoverage(
  slices: readonly string[],
  pages: readonly DocPage[],
  allowlist: Readonly<Record<string, unknown>>
): string[] {
  const problems: string[] = [];
  for (const slice of slices) {
    const page = citingPage(slice, pages);
    const listed = Object.hasOwn(allowlist, slice);
    if (!page && !listed)
      problems.push(
        `${FEATURES_DIR}/${slice}: no docs page cites this feature. Add the folder, or a file in it, to the "sources" of the page that describes it, or list it in ${COVERAGE_ALLOWLIST} with a one-line reason`
      );
    if (page && listed)
      problems.push(
        `${COVERAGE_ALLOWLIST}: "${slice}" is cited by ${page}, so remove it from the allowlist`
      );
  }
  for (const [slice, reason] of Object.entries(allowlist)) {
    if (typeof reason !== 'string' || reason.trim() === '')
      problems.push(`${COVERAGE_ALLOWLIST}: "${slice}" needs a one-line reason`);
    if (!slices.includes(slice))
      problems.push(`${COVERAGE_ALLOWLIST}: "${slice}" is not a folder in ${FEATURES_DIR}`);
  }
  return problems;
}

function featureSlices(): string[] {
  return sliceNames(fs.readdirSync(path.join(ROOT, FEATURES_DIR), { withFileTypes: true }));
}

function appSources(): string[] {
  return fs
    .readdirSync(path.join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|\.stories\.|^test\/|^i18n\//.test(file));
}

function undocumentedControls(pages: readonly DocPage[]): string[] {
  const keys = appSources().flatMap((file) => {
    const source = fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
    return /\bt\(/.test(source) ? controlLabelKeys(file, source) : [];
  });
  return undocumentedLabels(
    keys,
    pages.map((page) => page.body)
  );
}

export function collectProblems(pages: readonly DocPage[] = readDocPages()): string[] {
  const exists = (rel: string): boolean => fs.existsSync(path.join(ROOT, rel));
  const navAppLinks = frontmatterLinks(NAV_LINKS.data)
    .filter(isAppUrl)
    .flatMap((url) => {
      const problem = checkAppLink(url, exists);
      return problem ? [`${NAV_LINKS.file}: ${problem}`] : [];
    });
  const recommendations = pages.find((p) => p.file === RECOMMENDATION_PAGE);
  return [
    ...navAppLinks,
    ...pages.flatMap((p) => checkPage(p, exists)),
    ...checkStarterQuestions(pages),
    ...checkSidebar(
      pages.map((p) => p.file),
      sidebarLinks()
    ),
    ...checkScreenshotIds(pages),
    ...(recommendations
      ? checkRecommendations(recommendations)
      : [`${RECOMMENDATION_PAGE}: the page is missing`]),
    ...checkDiagrams(
      pages,
      fs.readdirSync(path.join(ROOT, DIAGRAMS_DIR)).filter((f) => f.endsWith('.svg'))
    ),
    ...checkDocLinks([...pages, NAV_LINKS, APP_HELP_LINKS], exists),
    ...checkMedia(pages, readManifest(), mediaDirFiles()),
    ...checkFeatureCoverage(featureSlices(), pages, coverageAllowlist),
    ...checkControlLabels(undocumentedControls(pages), labelAllowlist),
  ];
}

export function docsForStagedSources(
  pages: readonly DocPage[],
  staged: readonly string[]
): StagedSource[] {
  const hits: StagedSource[] = [];
  for (const page of pages) {
    if (staged.includes(page.file)) continue;
    for (const source of pageSources(page)) {
      const dir = source.endsWith('/') ? source : `${source}/`;
      const hit = staged.find((f) => f === source || f.startsWith(dir));
      if (hit) {
        hits.push({ page: page.file, source: hit });
        break;
      }
    }
  }
  return hits;
}

const RELEASE_BRANCH_PREFIX = 'release-please--';
const TITLE_TYPE = /^(\w+)(?:\([^)]*\))?!?:/;
const DOCS_NONE = /^Docs: none\b(.*)$/;

export interface PullRequest {
  readonly title: string;
  readonly body: string;
  readonly headRef: string;
  readonly changed: readonly string[];
}

type PrDocsVerdict =
  | { readonly pass: true; readonly reason: string }
  | { readonly pass: false; readonly pages: readonly StagedSource[] };

export function prTitleType(title: string): string | null {
  return TITLE_TYPE.exec(title)?.[1] ?? null;
}

export function docsNoneReason(body: string): string | null {
  for (const line of body.split(/\r?\n/)) {
    const reason = DOCS_NONE.exec(line)?.[1]
      .replace(/^[^\p{L}\p{N}]+/u, '')
      .trim();
    if (reason) return reason;
  }
  return null;
}

export function checkPrDocs(pr: PullRequest, pages: readonly DocPage[]): PrDocsVerdict {
  if (pr.headRef.startsWith(RELEASE_BRANCH_PREFIX)) return { pass: true, reason: 'release PR' };
  const type = prTitleType(pr.title);
  if (type !== 'feat') return { pass: true, reason: `title type "${type ?? 'none'}" is not feat` };
  if (pr.changed.some((file) => file.startsWith(`${DOCS_DIR}/`)))
    return { pass: true, reason: `changes ${DOCS_DIR}/` };
  const reason = docsNoneReason(pr.body);
  if (reason) return { pass: true, reason: `Docs: none, ${reason}` };
  return { pass: false, pages: docsForStagedSources(pages, pr.changed) };
}

export function prDocsFailure(hits: readonly StagedSource[]): string[] {
  const lines = [`\x1b[1;31m✗ user docs:\x1b[0m a feat PR must change a file under ${DOCS_DIR}/.`];
  if (hits.length > 0) {
    lines.push('  These pages describe files that this PR changes:');
    for (const hit of hits) lines.push(`    ${hit.page}  (source: ${hit.source})`);
  } else {
    lines.push(
      `  No docs page cites the files that this PR changes. Add or update a page under ${DOCS_DIR}/.`
    );
  }
  lines.push(
    '  If no page needs a change, add this line to the PR body, with the reason:',
    '    Docs: none, <the reason>'
  );
  return lines;
}

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

/** The allowlist at a commit. Null when that commit has none. */
function allowlistAt(ref: string): LabelAllowlist | null {
  if (git(['ls-tree', '--name-only', ref, '--', LABEL_ALLOWLIST]) === '') return null;
  return JSON.parse(git(['show', `${ref}:${LABEL_ALLOWLIST}`])) as LabelAllowlist;
}

function lastCommitTime(paths: string[]): number {
  const out = git(['log', '-1', '--format=%ct', '--', ...paths]);
  return out ? Number(out) : 0;
}

function main(): void {
  const mode = process.argv[2];
  const pages = readDocPages();

  if (mode === '--staged') {
    // --no-renames lists a moved file under its old path too, so a page that
    // names the old path still gets its warning.
    const staged = git(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=ACMRD'])
      .split('\n')
      .filter(Boolean);
    const hits = docsForStagedSources(pages, staged);
    if (hits.length > 0) {
      console.warn('\x1b[1;33m⚠ user docs:\x1b[0m these pages describe code you changed:');
      for (const hit of hits) console.warn(`  ${hit.page}  (source: ${hit.source})`);
      console.warn('  Update them in this commit if the change is visible to users.\n');
    }
    return;
  }

  if (mode === '--backlog') {
    const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
    if (!base) {
      console.error('--backlog needs --base=<ref>');
      process.exit(1);
    }
    const before = allowlistAt(base);
    const added = before ? addedToBacklog(before, labelAllowlist) : [];
    if (added.length === 0) {
      console.warn(`✓ user docs: the backlog did not grow since ${base}`);
      return;
    }
    console.error(
      '\x1b[1;31m✗ user docs:\x1b[0m the backlog of undocumented controls only shrinks.'
    );
    for (const key of added)
      console.error(`  ${key}: name it on a docs page, or move it to "exempt" with a reason`);
    process.exit(1);
  }

  if (mode === '--pr') {
    const { PR_TITLE, PR_BODY = '', PR_BASE, PR_HEAD_REF = '' } = process.env;
    if (!PR_TITLE || !PR_BASE) {
      console.error('--pr needs PR_TITLE and PR_BASE, and reads PR_BODY and PR_HEAD_REF');
      process.exit(1);
    }
    // --no-renames for the same reason as --staged: a page that names the old
    // path of a moved file still shows up.
    const changed = git(['diff', '--name-only', '--no-renames', `${PR_BASE}...HEAD`])
      .split('\n')
      .filter(Boolean);
    const verdict = checkPrDocs(
      { title: PR_TITLE, body: PR_BODY, headRef: PR_HEAD_REF, changed },
      pages
    );
    if (verdict.pass) {
      console.warn(`✓ user docs: ${verdict.reason}`);
      return;
    }
    for (const line of prDocsFailure(verdict.pages)) console.error(line);
    process.exit(1);
  }

  if (mode === '--stale') {
    const rows = pages
      .map((page) => {
        const sources = pageSources(page);
        const pageTime = lastCommitTime([page.file]);
        const sourceTime = sources.length > 0 ? lastCommitTime(sources) : 0;
        return { file: page.file, behindDays: (sourceTime - pageTime) / 86_400 };
      })
      .filter((row) => row.behindDays > 0)
      .sort((a, b) => b.behindDays - a.behindDays);
    if (rows.length === 0) console.warn('No docs page is older than its sources.');
    for (const row of rows)
      console.warn(`${row.behindDays.toFixed(1).padStart(6)} days  ${row.file}`);
    const manifest: Partial<Record<string, MediaEntry>> = readManifest();
    const shots = pages.flatMap((page) =>
      [...page.body.matchAll(SCREENSHOT_TAG)].map(([, id]) => ({ page, id }))
    );
    const missing = shots.filter(({ id }) => !manifest[id]);
    if (missing.length > 0)
      console.warn(`\n${missing.length} of ${shots.length} screenshots are not captured yet.`);
    // A capture older than its page's sources may show a UI that has changed.
    const old = shots.filter(({ page, id }) => {
      const entry = manifest[id];
      if (!entry) return false;
      const shotTime = lastCommitTime(mediaFiles(id, entry).map((f) => `${MEDIA_DIR}/${f}`));
      const sources = pageSources(page);
      return shotTime > 0 && sources.length > 0 && lastCommitTime(sources) > shotTime;
    });
    if (old.length > 0) {
      console.warn(`\n${old.length} captures are older than their page's sources:`);
      for (const { id } of old) console.warn(`  pnpm run capture:docs ${id}`);
    }
    return;
  }

  const problems = collectProblems(pages);
  if (problems.length > 0) {
    console.error('\x1b[1;31m✗ user docs check failed:\x1b[0m');
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith('check-user-docs.ts')) main();
