export interface PinSource {
  file: string;
  line: number;
}

export interface PinnedPackage {
  ecosystem: 'npm';
  name: string;
  version: string;
  source: PinSource;
}

export interface PinnedAction {
  name: string;
  sha: string;
  version?: string;
  source: PinSource;
}

export interface PinnedImage {
  repository: string;
  tag: string;
  digest: string;
  platforms: string[];
  source: PinSource;
}

export interface ToolchainPins {
  packages: PinnedPackage[];
  actions: PinnedAction[];
  images: PinnedImage[];
}

export interface ToolchainFiles {
  packageJson: string;
  dockerfile: string;
  dockerWorkflow: string;
  workflows: { path: string; text: string }[];
}

const FROM_LINE =
  /^FROM\s+(--platform=\S+\s+)?([a-z0-9][a-z0-9._/-]*):([A-Za-z0-9._-]+)@(sha256:[0-9a-f]{64})/i;
const COREPACK_PIN = /\bcorepack@(\d+\.\d+\.\d+)\b/;
const ACTION_PIN = /uses:\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/[^\s@]*)?@([0-9a-f]{40})\b/;
const CI_BUILD_PLATFORM = 'linux/amd64';

function lineOf(text: string, pattern: string): number {
  return text.split('\n').findIndex((l) => l.includes(pattern)) + 1;
}

// Docker Hub is the only registry the image check can read; anything else
// must fail loudly rather than drop out of the scan.
export function dockerHubRepository(image: string): string {
  const first = image.split('/')[0] ?? '';
  if (image.includes('/') && (first.includes('.') || first.includes(':'))) {
    throw new Error(`Unsupported registry for ${image}: only Docker Hub images are scanned`);
  }
  return image.includes('/') ? image : `library/${image}`;
}

export function publishedPlatforms(dockerWorkflow: string): string[] {
  const platforms = new Set<string>();
  for (const match of dockerWorkflow.matchAll(/^\s*platforms:\s*(\S+)\s*$/gm)) {
    for (const p of match[1].split(',')) if (p) platforms.add(p);
  }
  return platforms.size > 0 ? [...platforms].sort() : [CI_BUILD_PLATFORM];
}

export function readToolchainPins(files: ToolchainFiles): ToolchainPins {
  const packages: PinnedPackage[] = [];
  const actions: PinnedAction[] = [];
  const images: PinnedImage[] = [];

  const manifest: unknown = JSON.parse(files.packageJson);
  const packageManager =
    typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest
      ? manifest.packageManager
      : undefined;
  const pnpm =
    typeof packageManager === 'string' ? /^pnpm@(\d+\.\d+\.\d+)/.exec(packageManager) : null;
  if (pnpm?.[1]) {
    packages.push({
      ecosystem: 'npm',
      name: 'pnpm',
      version: pnpm[1],
      source: { file: 'package.json', line: lineOf(files.packageJson, '"packageManager"') },
    });
  }

  const shipped = publishedPlatforms(files.dockerWorkflow);
  files.dockerfile.split('\n').forEach((line, i) => {
    const from = FROM_LINE.exec(line.trim());
    if (from?.[2] && from[3] && from[4]) {
      // A $BUILDPLATFORM stage runs on the CI runner whatever the target, so
      // only the stages that ship need every published platform.
      const buildOnly = from.at(1)?.includes('BUILDPLATFORM') ?? false;
      images.push({
        repository: dockerHubRepository(from[2]),
        tag: from[3],
        digest: from[4],
        platforms: buildOnly ? [CI_BUILD_PLATFORM] : shipped,
        source: { file: 'Dockerfile', line: i + 1 },
      });
    }
    const corepack = COREPACK_PIN.exec(line);
    if (corepack?.[1] && line.trimStart().startsWith('RUN')) {
      packages.push({
        ecosystem: 'npm',
        name: 'corepack',
        version: corepack[1],
        source: { file: 'Dockerfile', line: i + 1 },
      });
    }
  });

  const seen = new Set<string>();
  for (const workflow of files.workflows) {
    workflow.text.split('\n').forEach((line, i) => {
      const action = ACTION_PIN.exec(line);
      if (!action?.[1] || !action[2]) return;
      const key = `${action[1]}@${action[2]}`;
      if (seen.has(key)) return;
      seen.add(key);
      actions.push({
        name: action[1],
        sha: action[2],
        source: { file: workflow.path, line: i + 1 },
      });
    });
  }

  return { packages, actions, images };
}

// Version comments beside a pinned SHA go stale when only the SHA is bumped,
// so the release is read from the tags that point at the commit itself.
// A shorter tag beside them, such as v7, moves to each new release.
export function versionsForCommit(lsRemoteTags: string, sha: string): string[] {
  const versions = lsRemoteTags
    .split('\n')
    .map((line) => line.split('\t'))
    .filter(([commit]) => commit === sha)
    .map((fields) => (fields.at(1) ?? '').replace(/^refs\/tags\//, '').replace(/\^\{\}$/, ''))
    .map((tag) => /^v?(\d+(?:\.\d+){0,2})$/.exec(tag)?.[1])
    .filter((v): v is string => v !== undefined)
    .map((v) => v.split('.').map(Number));
  versions.sort((a, b) => {
    if (a.length !== b.length) return b.length - a.length;
    for (let i = 0; i < a.length; i++) {
      const diff = (b[i] ?? 0) - (a[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  });
  return versions.filter((v) => v.length === versions[0]?.length).map((v) => v.join('.'));
}

export interface OsPackage {
  name: string;
  version: string;
}

function uniquePackages(list: OsPackage[]): OsPackage[] {
  const byKey = new Map(list.map((p) => [`${p.name}@${p.version}`, p]));
  return [...byKey.values()];
}

// OSV indexes Debian advisories by source package, so binary packages are
// reported under their Source name and version.
export function parseDpkgStatus(text: string): OsPackage[] {
  const packages: OsPackage[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    const fields = new Map<string, string>();
    for (const line of paragraph.split('\n')) {
      const field = /^([A-Za-z-]+):\s?(.*)$/.exec(line);
      if (field?.[1]) fields.set(field[1], field[2]);
    }
    const name = fields.get('Package');
    const version = fields.get('Version');
    if (!name || !version || !fields.get('Status')?.endsWith(' installed')) continue;
    const source = /^(\S+)(?:\s+\((.+)\))?$/.exec(fields.get('Source') ?? '');
    packages.push(
      source?.[1] ? { name: source[1], version: source.at(2) ?? version } : { name, version }
    );
  }
  return uniquePackages(packages);
}

export function parseApkInstalled(text: string): OsPackage[] {
  const packages: OsPackage[] = [];
  for (const record of text.split(/\n\s*\n/)) {
    const fields = new Map<string, string>();
    for (const line of record.split('\n')) {
      if (line[1] === ':') fields.set(line.slice(0, 1), line.slice(2));
    }
    const name = fields.get('o') ?? fields.get('P');
    const version = fields.get('V');
    if (name && version) packages.push({ name, version });
  }
  return uniquePackages(packages);
}

export function osvEcosystem(osRelease: string): string | undefined {
  const field = (key: string): string | undefined =>
    new RegExp(`^${key}="?([^"\\n]*)"?$`, 'm').exec(osRelease)?.[1];
  const id = field('ID');
  const version = field('VERSION_ID') ?? '';
  if (id === 'debian') return `Debian:${version.split('.')[0]}`;
  if (id === 'alpine') return `Alpine:v${version.split('.').slice(0, 2).join('.')}`;
  return undefined;
}

const decoder = new TextDecoder();

function cString(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return decoder.decode(end === -1 ? bytes : bytes.subarray(0, end));
}

function tarSize(field: Uint8Array): number {
  if (field[0] & 0x80) {
    return field.subarray(1).reduce((n, b) => n * 256 + b, 0);
  }
  return parseInt(cString(field).trim() || '0', 8);
}

function paxPath(data: Uint8Array): string | undefined {
  return /(?:^|\n)\d+ path=([^\n]*)\n/.exec(decoder.decode(data))?.[1];
}

export function readTarFiles(tar: Uint8Array, wanted: ReadonlySet<string>): Map<string, string> {
  const files = new Map<string, string>();
  let offset = 0;
  let longName: string | undefined;
  let paxName: string | undefined;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const size = tarSize(header.subarray(124, 136));
    const type = String.fromCharCode(header[156]);
    const data = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;

    if (type === 'L') {
      longName = cString(data);
      continue;
    }
    if (type === 'x') {
      paxName = paxPath(data);
      continue;
    }
    if (type === 'g') continue;

    const prefix = cString(header.subarray(345, 500));
    const ustarName = cString(header.subarray(0, 100));
    const name = (paxName ?? longName ?? (prefix ? `${prefix}/${ustarName}` : ustarName)).replace(
      /^\.?\//,
      ''
    );
    longName = undefined;
    paxName = undefined;
    if ((type === '0' || type === '\0') && wanted.has(name)) files.set(name, decoder.decode(data));
  }
  return files;
}

export interface OsvVulnerability {
  id: string;
  summary?: string;
  affected?: {
    package?: { ecosystem?: string; name?: string };
    ranges?: {
      events?: { introduced?: string; fixed?: string; last_affected?: string; limit?: string }[];
    }[];
  }[];
}

export function fixedVersions(vuln: OsvVulnerability, ecosystem: string, name: string): string[] {
  const fixed = new Set<string>();
  for (const affected of vuln.affected ?? []) {
    if (affected.package?.ecosystem !== ecosystem || affected.package.name !== name) continue;
    for (const range of affected.ranges ?? []) {
      for (const event of range.events ?? []) {
        if (event.fixed) fixed.add(event.fixed);
      }
    }
  }
  return [...fixed];
}

function parseVersion(version: string): number[] {
  const parts = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(version.trim());
  if (!parts) throw new Error(`Unparseable version: ${version}`);
  return parts.slice(1).flatMap((p: string | undefined) => (p === undefined ? [] : [Number(p)]));
}

// Compares only as many components as `bound` names, so `<= 11` covers 11.x.x.
function comparePrefix(version: number[], bound: number[]): number {
  for (let i = 0; i < bound.length; i++) {
    const diff = (version[i] ?? 0) - (bound[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

function satisfiesComparator(version: number[], comparator: string): boolean {
  if (comparator === '*') return true;
  const xRange = /^(\d+)(?:\.(\d+))?\.x$/.exec(comparator);
  if (xRange) {
    return comparePrefix(version, parseVersion(comparator.replace(/\.x$/, ''))) === 0;
  }
  const caret = /^\^(\d+\.\d+\.\d+)$/.exec(comparator);
  if (caret?.[1]) {
    const bound = parseVersion(caret[1]);
    return version[0] === bound[0] && comparePrefix(version, bound) >= 0;
  }
  const op = /^(<=|>=|<|>|=)?(\d+(?:\.\d+){0,2})$/.exec(comparator);
  if (op?.[2]) {
    const cmp = comparePrefix(version, parseVersion(op[2]));
    switch (op[1]) {
      case '<=':
        return cmp <= 0;
      case '>=':
        return cmp >= 0;
      case '<':
        return cmp < 0;
      case '>':
        return cmp > 0;
      default:
        return cmp === 0;
    }
  }
  throw new Error(`Unsupported range comparator: ${comparator}`);
}

export function satisfiesNodeRange(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  return range
    .split('||')
    .map((alt) => alt.trim().replace(/(<=|>=|<|>)\s+/g, '$1'))
    .filter((alt) => alt.length > 0)
    .some((alt) => alt.split(/\s+/).every((c) => satisfiesComparator(parsed, c)));
}

export interface NodeCoreEntry {
  cve?: string[];
  vulnerable?: string;
  patched?: string;
}

export interface NodeCoreAdvisory {
  id: string;
  cves: string[];
  patched: string;
}

export function nodeCoreAdvisories(
  index: Record<string, NodeCoreEntry>,
  version: string
): NodeCoreAdvisory[] {
  return Object.entries(index)
    .filter(
      ([, e]) =>
        e.vulnerable &&
        satisfiesNodeRange(version, e.vulnerable) &&
        !(e.patched && satisfiesNodeRange(version, e.patched))
    )
    .map(([id, e]) => ({ id, cves: e.cve ?? [], patched: e.patched ?? '' }));
}

export interface ImageProblem {
  key: string;
  text: string;
}

// An image advisory is ours to fix only when the tag's current build no longer
// carries it at all, fixable or not; otherwise re-pinning changes nothing and
// the wait is on upstream.
export function partitionByUpstreamFix(
  pinned: ImageProblem[],
  currentAdvisories: ReadonlySet<string> | undefined
): { fixedUpstream: ImageProblem[]; outstanding: ImageProblem[] } {
  if (!currentAdvisories) return { fixedUpstream: [], outstanding: pinned };
  return {
    fixedUpstream: pinned.filter((p) => !currentAdvisories.has(p.key)),
    outstanding: pinned.filter((p) => currentAdvisories.has(p.key)),
  };
}

export interface Finding {
  level: 'error' | 'warning';
  title: string;
  message: string;
  source: PinSource;
}

export interface AdvisedProduct {
  package?: { ecosystem?: string; name?: string } | null;
  vulnerable_version_range?: string | null;
  // The list of a repo has free text here. The global list has one release.
  patched_versions?: string | null;
  first_patched_version?: string | null;
}

export interface ActionAdvisory {
  ghsa_id: string;
  cve_id?: string | null;
  summary: string;
  vulnerabilities?: AdvisedProduct[] | null;
}

type AdvisoryFinding = Finding & { ids: string[] };

// One CVE can have two GHSA ids, and one commit can have two releases.
function uniqueFindings(findings: AdvisoryFinding[]): AdvisoryFinding[] {
  const errorsFirst = [...findings].sort((a, b) => a.level.localeCompare(b.level));
  return errorsFirst.filter(
    (f, i) => !errorsFirst.slice(0, i).some((o) => o.ids.some((id) => f.ids.includes(id)))
  );
}

type Fix = { version: string; numbers: number[]; exclusive: boolean };

function releaseNumbers(version: string): number[] {
  return /^\d+(\.\d+)*$/.test(version) ? version.split('.').map(Number) : [];
}

function patchText(products: AdvisedProduct[]): string {
  return products.map((p) => p.patched_versions ?? p.first_patched_version ?? '').join(', ');
}

function patchedReleases(products: AdvisedProduct[]): Fix[] {
  const named = /([<>]?=?)\s*(?:v(?=\d))?([\w.+-]*\d(?:[\w.+-]*\w)?)/gi;
  return [...patchText(products).matchAll(named)]
    .filter(([, op]) => !op.startsWith('<'))
    .map(([, op, v]) => ({ version: v, numbers: releaseNumbers(v), exclusive: op === '>' }));
}

function inRange(range: string, version: string): boolean {
  const comparators = range
    .replace(/([<>=])\s+|\bv(?=\d)/gi, '$1')
    .replace(/(?:,|\band\b)\s*(?=<)/gi, ' ')
    .replace(/,|\bor\b/gi, '||');
  try {
    return satisfiesNodeRange(version, comparators);
  } catch {
    // Free text such as "<= current" can cover any release.
    return true;
  }
}

export function concernsRelease(product: AdvisedProduct, version: string): boolean {
  const major = parseVersion(version)[0];
  const fixed = patchedReleases([product]).flatMap((f) => f.numbers.slice(0, 1));
  if (fixed.includes(major)) return true;
  if (fixed.length > 0 && fixed.every((f) => major > f)) return false;
  const range = product.vulnerable_version_range ?? '';
  return range.trim() === '' ? fixed.length === 0 : inRange(range, version);
}

async function pinHasFix(
  { name, sha, version }: PinnedAction,
  fixes: Fix[],
  read: (path: string) => Promise<unknown>
): Promise<boolean | undefined> {
  // Some actions tag each release on a detached build commit, so a later release does not
  // descend from the fix. A major can have more than one fix, and only the last one counts here.
  const pinned = releaseNumbers(version ?? '');
  const inMajor = fixes.filter((f) => pinned.length > 0 && f.numbers[0] === pinned[0]);
  const isPast = (f: Fix): boolean => comparePrefix(pinned, f.numbers) >= (f.exclusive ? 1 : 0);
  if (inMajor.length > 0 && inMajor.every(isPast)) return true;

  let answer: boolean | undefined;
  for (const fix of fixes) {
    for (const tag of [`v${fix.version}`, fix.version]) {
      // Only page 1 carries the diff, which is over 1 MB for some actions.
      const range = `${encodeURIComponent(tag)}...${sha}`;
      const answered = await read(`repos/${name}/compare/${range}?per_page=1&page=2`);
      const status = (answered as { status: string } | undefined)?.status;
      if (status === undefined) continue;
      if (status === 'ahead' || (status === 'identical' && !fix.exclusive)) return true;
      answer = false;
    }
  }
  return answer;
}

// The global list compares names exactly, and answers an empty list for another
// spelling. A workflow can use any, so `names` also holds the one of the repo.
interface ActionPin {
  action: PinnedAction;
  names: string[];
  published: ActionAdvisory[];
}

function listedProducts(advisory: ActionAdvisory, { action, names }: ActionPin): AdvisedProduct[] {
  const { version } = action;
  if (!version) return [];
  return (advisory.vulnerabilities ?? []).filter(
    (p) =>
      p.package?.ecosystem === 'actions' &&
      names.includes(p.package.name ?? '') &&
      inRange(p.vulnerable_version_range ?? '*', version)
  );
}

function publishedProducts(advisory: ActionAdvisory, version?: string): AdvisedProduct[] {
  // One advisory can also name a CLI whose versions match other tags of the repo.
  const all = advisory.vulnerabilities?.length ? advisory.vulnerabilities : [{}];
  const own = all.filter((p) => p.package?.ecosystem === 'actions');
  const products = own.length > 0 ? own : all;
  return !version || products.some((p) => concernsRelease(p, version)) ? products : [];
}

export async function actionAdvisoryFindings(
  actions: PinnedAction[],
  token?: string,
  request: typeof fetch = fetch
): Promise<Finding[]> {
  const read = async (path: string): Promise<unknown> => {
    const url = `https://api.github.com/${path}`;
    const res = await request(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (res.ok) return res.json();
    // A used-up rate limit says nothing about the tag, so it must not pass as "no such tag".
    if (path.includes('/compare/') && res.status !== 403 && res.status !== 429) return undefined;
    throw new Error(`GET ${url} -> ${res.status}`);
  };

  const readRepo = async (repo: string): Promise<[string, ActionAdvisory[]]> => {
    const [about, published] = await Promise.all([
      read(`repos/${repo}`),
      read(`repos/${repo}/security-advisories?state=published&per_page=100`),
    ]);
    return [(about as { full_name: string }).full_name, published as ActionAdvisory[]];
  };
  const repos = new Map<string, ReturnType<typeof readRepo>>();
  const pins = await Promise.all(
    actions.map(async (action): Promise<ActionPin> => {
      const key = action.name.toLowerCase();
      const repo = repos.get(key) ?? readRepo(key);
      repos.set(key, repo);
      const [fullName, published] = await repo;
      return { action, names: [...new Set([action.name, fullName])], published };
    })
  );

  const releases = pins.flatMap(({ action: { version }, names }) =>
    version ? names.map((name) => `${name}@${version}`) : []
  );
  const query = 'ecosystem=actions&is_withdrawn=false&per_page=100';
  const listed = (
    releases.length > 0 ? await read(`advisories?${query}&affects=${releases.join(',')}`) : []
  ) as ActionAdvisory[];

  const checkPin = async (pin: ActionPin): Promise<AdvisoryFinding[]> => {
    const { action } = pin;
    const findings: AdvisoryFinding[] = [];
    const check = async (advisory: ActionAdvisory, products: AdvisedProduct[], known: boolean) => {
      if (products.length === 0) return;
      const fixes = patchedReleases(products);
      const hasFix = await pinHasFix(action, fixes, read);
      if (hasFix) return;
      const fixable = hasFix === false || (known && fixes.length > 0);
      findings.push({
        level: fixable ? 'error' : 'warning',
        title: `${action.name}@${action.version ?? action.sha.slice(0, 12)}: ${advisory.ghsa_id}`,
        message: fixable
          ? `${advisory.summary} (fixed in ${patchText(products)})`
          : 'No fixed release that GitHub can compare with the pin.',
        source: action.source,
        ids: [advisory.ghsa_id, advisory.cve_id].flatMap((id) => (id ? `${id} ${action.sha}` : [])),
      });
    };
    // The global list selected the release itself, so a missing tag leaves no doubt there.
    for (const a of listed) await check(a, listedProducts(a, pin), true);
    for (const a of pin.published) await check(a, publishedProducts(a, action.version), false);
    return findings;
  };
  return uniqueFindings((await Promise.all(pins.map(checkPin))).flat());
}

function escapeData(s: string): string {
  return s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(s: string): string {
  return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

export function githubAnnotation(finding: Finding): string {
  const props = [
    `file=${escapeProperty(finding.source.file)}`,
    `line=${finding.source.line}`,
    `title=${escapeProperty(finding.title)}`,
  ].join(',');
  return `::${finding.level} ${props}::${escapeData(finding.message)}`;
}
