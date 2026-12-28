import { describe, expect, it } from 'vitest';
import {
  actionAdvisoryFindings,
  concernsRelease,
  dockerHubRepository,
  fixedVersions,
  githubAnnotation,
  nodeCoreAdvisories,
  osvEcosystem,
  parseApkInstalled,
  parseDpkgStatus,
  partitionByUpstreamFix,
  publishedPlatforms,
  readTarFiles,
  readToolchainPins,
  satisfiesNodeRange,
  versionsForCommit,
  type ActionAdvisory,
  type AdvisedProduct,
} from './check-toolchain-advisories.core.js';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const SHA = 'b'.repeat(40);

function tarHeader(name: string, size: number, type: string): Uint8Array {
  const header = new Uint8Array(512);
  const enc = new TextEncoder();
  header.set(enc.encode(name.slice(0, 100)), 0);
  header.set(enc.encode(size.toString(8).padStart(11, '0')), 124);
  header.set(enc.encode(type), 156);
  header.set(enc.encode('ustar\u000000'), 257);
  return header;
}

function tar(entries: { name: string; body: string; type?: string }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const e of entries) {
    const body = new TextEncoder().encode(e.body);
    chunks.push(tarHeader(e.name, body.length, e.type ?? '0'));
    const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);
    padded.set(body);
    chunks.push(padded);
  }
  chunks.push(new Uint8Array(1024));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

describe('readToolchainPins', () => {
  const dockerfile = [
    '# syntax=docker/dockerfile:1',
    `FROM --platform=$BUILDPLATFORM node:26-bookworm-slim@${DIGEST} AS build`,
    'RUN npm install -g corepack@0.36.0 && corepack enable',
    '# corepack@9.9.9 in a comment is not a pin',
    `FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim@${DIGEST}`,
    'FROM build AS unpinned',
  ].join('\n');
  const OTHER_SHA = 'c'.repeat(40);

  const pins = readToolchainPins({
    packageJson: '{\n  "name": "x",\n  "packageManager": "pnpm@11.28.8+sha512.abc"\n}',
    dockerfile,
    dockerWorkflow:
      '          platforms: linux/amd64\n          platforms: linux/amd64,linux/arm64\n',
    workflows: [
      {
        path: '.github/workflows/ci.yml',
        text: [
          `      - uses: actions/checkout@${SHA} # v7.0.1`,
          `      - uses: actions/checkout@${SHA} # v5`,
          `      - uses: actions/checkout@${OTHER_SHA}`,
          `    uses: google/osv-scanner-action/.github/workflows/scan.yml@${SHA} # v2.7.0`,
          '      - uses: ./.github/actions/setup-pnpm',
          '      - uses: actions/cache@v4',
        ].join('\n'),
      },
    ],
  });

  it('reads pnpm from packageManager without its hash suffix', () => {
    expect(pins.packages).toContainEqual({
      ecosystem: 'npm',
      name: 'pnpm',
      version: '11.28.8',
      source: { file: 'package.json', line: 3 },
    });
  });

  it('reads corepack only from a RUN line', () => {
    const corepack = pins.packages.filter((p) => p.name === 'corepack');
    expect(corepack).toEqual([
      {
        ecosystem: 'npm',
        name: 'corepack',
        version: '0.36.0',
        source: { file: 'Dockerfile', line: 3 },
      },
    ]);
  });

  it('scans a $BUILDPLATFORM stage on the CI runner only and a shipped stage on every published platform', () => {
    expect(pins.images).toEqual([
      {
        repository: 'library/node',
        tag: '26-bookworm-slim',
        digest: DIGEST,
        platforms: ['linux/amd64'],
        source: { file: 'Dockerfile', line: 2 },
      },
      {
        repository: 'nginxinc/nginx-unprivileged',
        tag: '1.31.7-alpine-slim',
        digest: DIGEST,
        platforms: ['linux/amd64', 'linux/arm64'],
        source: { file: 'Dockerfile', line: 5 },
      },
    ]);
  });

  it('keys actions by commit, ignoring version comments, and skips local and tag refs', () => {
    expect(pins.actions.map((a) => `${a.name}@${a.sha.slice(0, 1)}:${a.source.line}`)).toEqual([
      'actions/checkout@b:1',
      'actions/checkout@c:3',
      'google/osv-scanner-action@b:4',
    ]);
  });
});

describe('publishedPlatforms', () => {
  it('falls back to the CI runner platform when the workflow names none', () => {
    expect(publishedPlatforms('jobs: {}\n')).toEqual(['linux/amd64']);
  });
});

describe('versionsForCommit', () => {
  const lsRemote = [
    `${SHA}\trefs/tags/v7`,
    `${SHA}\trefs/tags/v7.0.0`,
    `${SHA}\trefs/tags/v7.0.1`,
    `${SHA}\trefs/tags/latest`,
    `${'d'.repeat(40)}\trefs/tags/v6.0.0`,
    `${'e'.repeat(40)}\trefs/tags/v2.7.0`,
    `${'f'.repeat(40)}\trefs/tags/v2.7.0^{}`,
  ].join('\n');

  it('picks each release on the commit, without the moving major tag', () => {
    expect(versionsForCommit(lsRemote, SHA)).toEqual(['7.0.1', '7.0.0']);
  });

  it('follows the peeled commit of an annotated tag', () => {
    expect(versionsForCommit(lsRemote, 'f'.repeat(40))).toEqual(['2.7.0']);
  });

  it('returns an empty list for a commit no version tag points at', () => {
    expect(versionsForCommit(lsRemote, '1'.repeat(40))).toEqual([]);
  });
});

describe('dockerHubRepository', () => {
  it('rejects images from other registries instead of skipping them', () => {
    expect(() => dockerHubRepository('ghcr.io/owner/image')).toThrow(/Unsupported registry/);
  });
});

describe('parseDpkgStatus', () => {
  it('reports installed packages under their source name and version', () => {
    const status = [
      'Package: libc6',
      'Status: install ok installed',
      'Source: glibc',
      'Version: 2.36-9+deb12u14',
      '',
      'Package: libgnutls30',
      'Status: install ok installed',
      'Source: gnutls28 (3.7.9-2+deb12u7)',
      'Version: 3.7.9-2+deb12u7b1',
      'Description: GNU TLS library',
      ' .',
      ' continuation line',
      '',
      'Package: bash',
      'Status: install ok installed',
      'Version: 5.2.15-2+b9',
      '',
      'Package: removed-thing',
      'Status: deinstall ok config-files',
      'Version: 1.0',
    ].join('\n');
    expect(parseDpkgStatus(status)).toEqual([
      { name: 'glibc', version: '2.36-9+deb12u14' },
      { name: 'gnutls28', version: '3.7.9-2+deb12u7' },
      { name: 'bash', version: '5.2.15-2+b9' },
    ]);
  });
});

describe('parseApkInstalled', () => {
  it('reports packages under their origin and dedupes subpackages', () => {
    const db = [
      'P:zlib',
      'V:1.3.2-r0',
      'o:zlib',
      '',
      'P:libssl3',
      'V:3.5.4-r0',
      'o:openssl',
      '',
      'P:libcrypto3',
      'V:3.5.4-r0',
      'o:openssl',
    ].join('\n');
    expect(parseApkInstalled(db)).toEqual([
      { name: 'zlib', version: '1.3.2-r0' },
      { name: 'openssl', version: '3.5.4-r0' },
    ]);
  });
});

describe('osvEcosystem', () => {
  it('maps os-release to the OSV ecosystem name', () => {
    expect(
      osvEcosystem('PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\nVERSION_ID="12"\n')
    ).toBe('Debian:12');
    expect(osvEcosystem('ID=alpine\nVERSION_ID=3.24.3\n')).toBe('Alpine:v3.24');
    expect(osvEcosystem('ID=fedora\nVERSION_ID=44\n')).toBeUndefined();
  });
});

describe('readTarFiles', () => {
  it('returns only the wanted regular files, normalising ./ prefixes', () => {
    const archive = tar([
      { name: './var/lib/dpkg/status', body: 'Package: bash\n' },
      { name: 'etc/other', body: 'ignored' },
      { name: 'etc/os-release', body: '', type: '2' },
    ]);
    const files = readTarFiles(archive, new Set(['var/lib/dpkg/status', 'etc/os-release']));
    expect([...files]).toEqual([['var/lib/dpkg/status', 'Package: bash\n']]);
  });

  it('applies GNU long names and pax paths to the entry that follows', () => {
    const long = `usr/${'x'.repeat(120)}/status`;
    const archive = tar([
      { name: '././@LongLink', body: `${long}\u0000`, type: 'L' },
      { name: 'truncated', body: 'from-long-name' },
      { name: 'PaxHeaders/1', body: '30 path=lib/apk/db/installed\n', type: 'x' },
      { name: 'short', body: 'from-pax' },
    ]);
    const files = readTarFiles(archive, new Set([long, 'lib/apk/db/installed']));
    expect(files.get(long)).toBe('from-long-name');
    expect(files.get('lib/apk/db/installed')).toBe('from-pax');
  });
});

describe('fixedVersions', () => {
  it('collects fixed events for the matching ecosystem and package only', () => {
    const vuln = {
      id: 'X-1',
      affected: [
        {
          package: { ecosystem: 'Alpine:v3.24', name: 'zlib' },
          ranges: [{ events: [{ introduced: '0' }, { fixed: '1.3.2-r1' }] }],
        },
        {
          package: { ecosystem: 'Alpine:v3.23', name: 'zlib' },
          ranges: [{ events: [{ fixed: '1.3.1-r9' }] }],
        },
      ],
    };
    expect(fixedVersions(vuln, 'Alpine:v3.24', 'zlib')).toEqual(['1.3.2-r1']);
    expect(
      fixedVersions(
        {
          id: 'X-2',
          affected: [
            {
              package: { ecosystem: 'Debian:12', name: 'glibc' },
              ranges: [{ events: [{ introduced: '0' }] }],
            },
          ],
        },
        'Debian:12',
        'glibc'
      )
    ).toEqual([]);
  });
});

describe('satisfiesNodeRange', () => {
  it.each([
    ['26.12.1', '22.x || 24.x || 26.x', true],
    ['26.12.1', '^26.12.1', true],
    ['26.12.0', '^26.12.1', false],
    ['27.0.0', '^26.12.1', false],
    ['26.12.1', '26.12.x', true],
    ['26.13.0', '26.12.x', false],
    ['11.9.0', '<= 11', true],
    ['12.0.0', '<= 11', false],
    ['4.4.0', '>=4.0.0 <4.5.0', true],
    ['4.5.0', '>=4.0.0 <4.5.0', false],
    ['26.0.0', '>= 25.0.0', true],
    ['26.12.1', '26.12.1', true],
  ])('%s in %s -> %s', (version, range, expected) => {
    expect(satisfiesNodeRange(version, range)).toBe(expected);
  });

  it('throws on a range shape it does not understand', () => {
    expect(() => satisfiesNodeRange('26.0.0', '~26.1.0')).toThrow(/Unsupported range/);
  });
});

describe('nodeCoreAdvisories', () => {
  const index = {
    '195': { cve: ['CVE-A'], vulnerable: '24.x || 26.x', patched: '^24.22.1 || ^26.12.1' },
    '12': { cve: ['CVE-OLD'], vulnerable: '<= 11', patched: '' },
    '99': { vulnerable: '26.x' },
  };

  it('reports entries whose vulnerable range matches and patched range does not', () => {
    expect(nodeCoreAdvisories(index, '26.12.0')).toEqual([
      { id: '99', cves: [], patched: '' },
      { id: '195', cves: ['CVE-A'], patched: '^24.22.1 || ^26.12.1' },
    ]);
    expect(nodeCoreAdvisories(index, '26.12.1').map((a) => a.id)).toEqual(['99']);
  });
});

describe('partitionByUpstreamFix', () => {
  const a = { key: 'zlib:X-1', text: 'zlib' };
  const b = { key: 'node:195', text: 'node' };

  it('treats everything as outstanding when the pin is already the current build', () => {
    expect(partitionByUpstreamFix([a, b], undefined)).toEqual({
      fixedUpstream: [],
      outstanding: [a, b],
    });
  });

  it('splits by what the current build still carries', () => {
    expect(partitionByUpstreamFix([a, b], new Set([a.key]))).toEqual({
      fixedUpstream: [b],
      outstanding: [a],
    });
  });

  it('keeps an advisory outstanding when the current build still carries it with no fix', () => {
    const presentButUnfixable = new Set([a.key, b.key]);
    expect(partitionByUpstreamFix([a, b], presentButUnfixable).fixedUpstream).toEqual([]);
  });
});

describe('actionAdvisoryFindings', () => {
  const OWN = 'repos/o/act/security-advisories?state=published&per_page=100';
  const GLOBAL = 'advisories?ecosystem=actions&is_withdrawn=false&per_page=100&affects=';
  const product = (patched: string, range: string, ecosystem = 'actions'): AdvisedProduct => ({
    package: { ecosystem },
    patched_versions: patched,
    vulnerable_version_range: range,
  });
  const listed = (fixed: string | null, range: string, name = 'O/Act'): AdvisedProduct => ({
    ...{ package: { ecosystem: 'actions', name }, vulnerable_version_range: range },
    first_patched_version: fixed,
  });
  const advisory = (vulnerabilities: AdvisedProduct[], id = '1'): ActionAdvisory => ({
    ghsa_id: `GHSA-${id}`,
    cve_id: 'CVE-1',
    summary: 'Bad.',
    vulnerabilities,
  });

  // A pin is `name@version`, or `name@` without a release tag, and can end with
  // `@sha`. A number is a status, and a string is the answer of the compare API.
  async function scan(pins: string[], answers: Record<string, unknown>, token = '') {
    const calls: string[] = [];
    const request = (url: string, init: { headers: Record<string, string> }) => {
      const path = url.replace('https://api.github.com/', '');
      calls.push(`${path} ${init.headers.Authorization ?? 'no token'}`);
      const [, tag] = /compare\/(.+)\.\.\./.exec(path) ?? [];
      const known: Record<string, unknown> = {
        [OWN]: [],
        'repos/o/act': { full_name: 'O/Act' },
        ...answers,
      };
      const answer = path.startsWith(GLOBAL)
        ? (answers[GLOBAL] ?? [])
        : (known[tag ?? path] ?? 404);
      const status = typeof answer === 'number' ? answer : 200;
      const body = typeof answer === 'string' ? { status: answer } : answer;
      return Promise.resolve(Response.json(body, { status }));
    };
    const actions = pins.map((pin, line) => {
      const [name, version, sha = SHA] = pin.split('@');
      return { name, sha, version: version || undefined, source: { file: 'ci.yml', line } };
    });
    const findings = await actionAdvisoryFindings(actions, token, request as typeof fetch);
    return { calls, findings, levels: findings.map((f) => `${f.level}:${f.source.line}`) };
  }

  it.each([
    ['the fix is an ancestor', '', '1.0.5', { 'v1.0.5': 'ahead' }, []],
    ['the pin is the fix', '', '1.0.5', { 'v1.0.5': 'identical' }, []],
    ['the tag has no v', '', 'v1.0.5', { '1.0.5': 'ahead' }, []],
    ['the pin is older', '', '1.0.5', { 'v1.0.5': 'behind' }, ['error:0']],
    ['the pin has one fix of a list', '', '3.9.7, 4.9.7', { 'v4.9.7': 'ahead' }, []],
    ['the pin has no fix of a list', '', '3.9.7 4.9.7', { 'v3.9.7': 'diverged' }, ['error:0']],
    ['the fix comes after a release', '', '> v1.0.4', { 'v1.0.4': 'identical' }, ['error:0']],
    ['the tag does not exist', '', '1.0.5', {}, ['warning:0']],
    ['GitHub fails on the tag', '', '1.0.5', { 'v1.0.5': 500 }, ['warning:0']],
    ['no fix exists', '1.0.4', 'none', {}, ['warning:0']],
    ['a later release is detached', '1.0.6', '1.0.5', { 'v1.0.5': 'diverged' }, []],
    ['a later minor has its own fix', '1.5.0', '1.4.1, 1.6.2', { 'v1.4.1': 'behind' }, ['error:0']],
    ['the fix is also a major tag', '1.0.4', '1.0.5, v1', { 'v1.0.5': 'behind' }, ['error:0']],
    ['the major is not named', '5.0.0', '1.0.5', { 'v1.0.5': 'diverged' }, []],
  ])('reads the list of a repo when %s', async (_, version, patched, answers, levels) => {
    const own = { [OWN]: [advisory([product(patched, '< 1.6.2')])] };
    expect((await scan([`o/act@${version}`], { ...own, ...answers })).levels).toEqual(levels);
  });

  it('ignores the fix of another product, and keeps an advisory that names none', async () => {
    const products = [product('3.2.3', '< 3.2.3'), product('2.0.3', '< 2.0.3', '')];
    const answers = { [OWN]: [advisory(products)], 'v3.2.3': 'behind', 'v2.0.3': 'ahead' };
    expect((await scan(['o/act@'], answers)).levels).toEqual(['error:0']);
    expect((await scan(['o/act@1.0.5'], { [OWN]: [advisory([])] })).levels).toEqual(['warning:0']);
  });

  it('asks the global list one time for all releases, in the spelling of the pin and of the repo', async () => {
    const other = {
      'repos/x/y': { full_name: 'x/y' },
      'repos/x/y/security-advisories?state=published&per_page=100': [],
    };
    const pins = ['o/act@1.0.5', 'o/act@1.0.6', 'x/y@2', 'x/y@'];
    const { calls } = await scan(pins, other);
    const affects = 'o/act@1.0.5,O/Act@1.0.5,o/act@1.0.6,O/Act@1.0.6,x/y@2';
    const asked = calls.filter((c) => c.startsWith('advisories'));
    expect(asked).toEqual([`${GLOBAL}${affects} no token`]);
    expect((await scan(['x/y@'], other)).calls.join()).not.toContain(GLOBAL);
  });

  it('gives each release that the global list names its own result', async () => {
    const answers = {
      [GLOBAL]: [
        advisory([listed('1.0.5', '>= 1.0.3, < 1.0.5'), listed('9.0.0', '< 9.0.0', 'x/y')], '1'),
        advisory([listed(null, '= 1.0.2')], '2'),
      ].map((a) => ({ ...a, cve_id: null })),
    };
    const pins = ['o/act@1.0.4', 'o/act@1.0.2', 'o/act@1.0.5', 'o/act@'];
    const { findings, levels } = await scan(pins, answers);
    expect(levels).toEqual(['error:0', 'warning:1']);
    expect(findings[0]?.message).toBe('Bad. (fixed in 1.0.5)');
  });

  it('compares a short version with the fix in the global list', async () => {
    const answers = { [GLOBAL]: [advisory([listed('1.0.5', '< 1.0.5')])], 'v1.0.5': 'ahead' };
    expect((await scan(['o/act@1'], answers)).levels).toEqual([]);
  });

  it('reports an advisory of both lists one time, and an error before a warning', async () => {
    const global = [advisory([listed('1.0.5', '< 1.0.5')], '2')];
    const same = await scan(['o/act@1.0.4'], {
      [OWN]: [advisory([product('1.0.5', '')])],
      [GLOBAL]: global,
      'v1.0.5': 'behind',
    });
    expect(same.findings.map((f) => f.title)).toEqual(['o/act@1.0.4: GHSA-2']);
    const unfixed = { [OWN]: [advisory([product('', '')])], [GLOBAL]: global };
    expect((await scan(['o/act@1.0.4'], unfixed)).levels).toEqual(['error:0']);
  });

  it('reports a commit one time when any of its releases is vulnerable', async () => {
    const pins = ['o/act@1.0.6', 'o/act@1.0.5', 'o/act@1.0.4', 'o/act@1.0.4@other'];
    const answers = { [GLOBAL]: [advisory([listed('2.0.0', '<= 1.0.5')])], 'v2.0.0': 'behind' };
    expect((await scan(pins, answers)).levels).toEqual(['error:1', 'error:3']);
  });

  it('reads each repo one time, with the token only when there is one', async () => {
    const paths = ['repos/o/act', OWN];
    const { calls } = await scan(['o/act@', 'O/Act@'], {});
    expect(calls).toEqual(paths.map((path) => `${path} no token`));
    const withToken = await scan(['o/act@'], {}, 't');
    expect(withToken.calls).toEqual(paths.map((path) => `${path} Bearer t`));
  });

  it.each([
    ['the repo', { 'repos/o/act': 404 }],
    ['the list of the repo', { [OWN]: 404 }],
    ['the global list', { [GLOBAL]: 503 }],
    ['the rate limit', { [OWN]: [advisory([product('1.0.5', '')])], 'v1.0.5': 403 }],
  ])('fails when a request fails: %s', async (_, answers) => {
    await expect(scan(['o/act@1.0.4'], answers)).rejects.toThrow(/-> (404|503|403)$/);
  });

  it.each([
    ['>= 4.0.0 and < 4.39.7', '', '5.0.0', false],
    ['<= 1.1.0, <= 2.1.0', '1.1.1, 2.1.1', '2.0.0', true],
    ['>= 3.26.11 and <= 3.28.2, or >= 2.26.11 and < 3', '3.28.3', '2.27.0', true],
    ['< v2', '>= v3', '2.0.0', false],
    ['= 1.3.0, = 1.3.1', '2.0.0', '1.3.1', true],
    ['>= 1.11.6', '1.17.0', '2.0.0', false],
    ['<= current', 'none', '7.0.0', true],
    ['', '4.1.3', '3.0.0', false],
  ])('range "%s" with the fix "%s" concerns %s: %s', (range, patched, version, expected) => {
    expect(concernsRelease(product(patched, range), version)).toBe(expected);
  });
});

describe('githubAnnotation', () => {
  it('escapes property and message separators', () => {
    expect(
      githubAnnotation({
        level: 'error',
        title: 'pnpm@1: GHSA-x, y',
        message: '50% off\nnext',
        source: { file: 'package.json', line: 8 },
      })
    ).toBe('::error file=package.json,line=8,title=pnpm@1%3A GHSA-x%2C y::50%25 off%0Anext');
  });
});
