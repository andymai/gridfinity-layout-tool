import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isDoc, isTest, riskAreas, type RiskArea } from './risk.core.ts';

const areasOf = (...paths: string[]): RiskArea[] => [
  ...riskAreas(paths.map((path) => ({ path, patch: '' }))).keys(),
];

describe('riskAreas', () => {
  it.each([
    'src/core/storage/LayoutManager.ts',
    'src/core/sync/engine.ts',
    'src/core/store/settings.ts',
    'src/shared/hooks/useLayoutFolders.ts',
    'src/shell/sync/useDeleteAccountFlow.tsx',
    'src/features/cloud-share/components/ShareButton/SharePopover.tsx',
    'src/features/bin-designer/storage/DesignerStorage.ts',
    'src/features/design-linking/hooks/useKnifeRestPairing.ts',
    'src/core/cqrs/undo/historyStore.ts',
    'src/shared/utils/stashedBins.ts',
    'api/sync/[kind]/[id].ts',
    'api/share/[id].ts',
    'api/oauth/token.ts',
    'api/kofi-webhook.ts',
    'api/_lib/session.ts',
    'api/_lib/validation.ts',
    'src/shared/pwa/saveBeforeReload.ts',
    'src/features/bin-designer/hooks/useDebouncedDesignWrite.ts',
    'src/features/bin-designer/constants/paramMigrationLid.ts',
  ])('puts %s in saved data', (path) => {
    expect(areasOf(path)).toEqual(['savedData']);
  });

  it.each([
    '.github/workflows/ci.yml',
    '.github/actions/setup-pnpm/action.yml',
    '.github/factory/review-prompt.md',
    'scripts/factory/gate.ts',
    'scripts/check-doc-drift.ts',
    'scripts/core-reach.ts',
    'scripts/generator-reach.ts',
    '.husky/pre-commit',
    '.claude/agents/i18n-reviewer.md',
    '.claude/hooks/auto-format.sh',
    'api/.greptile/rules.md',
    'vitest.config.ts',
    'playwright.smoke.config.ts',
    'pnpm-workspace.yaml',
    'Dockerfile',
  ])('puts %s in CI and factory', (path) => {
    expect(areasOf(path)).toEqual(['ci']);
  });

  it.each([
    'src/core/sync/engine.test.ts',
    'src/core/storage/testing/twoTabs.ts',
    'scripts/factory/workflows.test.ts',
    'e2e/sync/sign-in.spec.ts',
    'src/core/storage/README.md',
    '.claude/skills/software-factory/SKILL.md',
    '.github/ISSUE_TEMPLATE/agent_task.yml',
    'src/features/generation/worker/generators/binGenerator.ts',
    'src/features/grid-editor/components/Bin/Bin.tsx',
    'src/features/design-linking/components/DesignsTray/DesignsTray.tsx',
    'src/i18n/locales/en.ts',
  ])('leaves %s out', (path) => {
    expect(areasOf(path)).toEqual([]);
  });

  it('names the files of each area', () => {
    const files = ['.github/workflows/ci.yml', 'src/core/sync/engine.ts', 'README.md'];
    expect([...riskAreas(files.map((path) => ({ path, patch: '' })))]).toEqual([
      ['savedData', ['src/core/sync/engine.ts']],
      ['ci', ['.github/workflows/ci.yml']],
    ]);
  });

  const path = 'src/shell/Header/ProjectName.tsx';
  const risky = (patch: string | null, file = path): boolean =>
    riskAreas([{ path: file, patch }]).has('savedData');

  it('finds a change next to a call that writes a layout or a design', () => {
    expect(risky('@@ -1 +1 @@\n-  const next = name;\n   void renameLayoutEntry(id, next);')).toBe(
      true
    );
    expect(risky('@@ -1 +1 @@\n+  await saveDesign(design);')).toBe(true);
    expect(risky('@@ -1 +1 @@\n+  const label = getLayoutName(id);')).toBe(false);
    expect(risky('@@ -9 +9 @@ export function migrateBaseplateParams(\n+  if (old) x();')).toBe(
      true
    );
    expect(risky('@@ -1 +1 @@\n+// saveDesign(design) runs later')).toBe(false);
  });

  it('takes package.json as a CI file when a script or a size limit changes', () => {
    const areas = (patch: string | null) => [
      ...riskAreas([{ path: 'package.json', patch }]).keys(),
    ];
    expect(
      areas('@@ -9 +9 @@\n-    "check:i18n": "tsx scripts/check.ts",\n+    "check:i18n": "true",')
    ).toEqual(['ci']);
    expect(areas(null)).toEqual(['ci']);
    expect(areas('@@ -9 +9 @@\n-      "limit": "10 kB"\n+      "limit": "20 kB"')).toEqual(['ci']);
    expect(areas('@@ -9 +9 @@\n     "lint": "oxlint",\n+    "three": "^0.180.0",')).toEqual([]);
  });

  it('counts a file as risky when GitHub leaves its hunks out', () => {
    expect(risky(null)).toBe(true);
    expect(risky(null, 'src/i18n/locales/de.json')).toBe(false);
  });
});

describe('isDoc and isTest', () => {
  it('counts the prompts and the Greptile rules as code', () => {
    expect(isDoc('.github/factory/worker-prompt.md')).toBe(false);
    expect(isDoc('.greptile/rules.md')).toBe(false);
    expect(isDoc('docs/schemas/layout.schema.json')).toBe(true);
    expect(isTest('src/core/sync/engine.ts')).toBe(false);
  });
});

describe('the risk list', () => {
  const ROOT = join(import.meta.dirname, '../..');
  const DATABASE =
    /\b(?:openSingleton|createDbAccessor|openDB)\s*(?:<[^(]*>)?\(|\bindexedDB\.(?:open|deleteDatabase)\(|\.objectStore\(/;
  const REDIS_OR_BLOB =
    /\b(?:redis|client|kv|multi|pipeline|store)\w*\??\.(?:set|del|hset|hdel|hincrby|zadd|zrem|sadd|srem|eval|incr|expire|unlink|rename|multi)\(|from '@vercel\/blob'/i;
  /** Nothing of a person gets lost with these: limits, copies that the app can make again, and data that expires. */
  const NOT_RISKY = [
    'api/_lib/assistantScan.ts',
    'api/_lib/binFilesLink.ts',
    'api/_lib/docsAsk/pending.ts',
    'api/_lib/docsAsk/spend.ts',
    'api/_lib/docsAsk/title.ts',
    'api/_lib/mcp/photoScans.ts',
    'api/_lib/traceServer.ts',
    'api/bin-files/[id].ts',
    'api/scan-session.ts',
    'api/scan-session/[token].ts',
    'src/features/baseplate/utils/exportCache.ts',
    'src/shared/exportDestination/exportFolder.ts',
    'src/shared/generation/meshPersistence.ts',
  ];

  const writers = (dir: string, pattern: RegExp): string[] =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .map((file) => `${dir}/${file.replaceAll('\\', '/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !isTest(file))
      .filter((file) => pattern.test(readFileSync(join(ROOT, file), 'utf8')));

  it('holds each file that writes a browser database, Redis, or Blob', () => {
    const found = [...writers('src', DATABASE), ...writers('api', REDIS_OR_BLOB)];
    expect(found.length).toBeGreaterThan(40);
    const unlisted = found.filter((file) => !areasOf(file).includes('savedData')).sort();
    // A new file here belongs in RISK_PATHS, unless nothing of a person can get lost with it.
    expect(unlisted).toEqual(NOT_RISKY);
  });
});
