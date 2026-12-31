export type RiskArea = 'savedData' | 'ci';

/**
 * The files that make a pull request risky: code that saves, syncs, shares, or
 * deletes what a person made, code that decides who may do that, and files that
 * decide what CI and the factory check. risk.core.test.ts fails when a new file
 * opens a browser database or writes to Redis or Blob and is not in this list.
 */
const RISK_PATHS: Readonly<Record<RiskArea, readonly RegExp[]>> = {
  savedData: [
    /^api\/(auth|oauth|sync|share|supporters|community|meshes)(\/|\.ts$)/,
    /^api\/(credits|kofi-webhook|liveblocks-auth|stripe-webhook)\.ts$/,
    /^api\/mcp\/account\.ts$/,
    /^api\/_lib\/(account|blobStore|community|cookies|lwwTiebreaker|mesh|quota|redis|session|share|supporter|user)[^/]*$/,
    /^api\/_lib\/\w*[vV]alidation\w*\.ts$/,
    /^api\/_lib\/(credits|oauth)\//,
    /^api\/_lib\/mcp\/(account|proposal|scopeGate|version)[^/]*$/,
    // Its count is in the record that holds the credits of an account.
    /^api\/_lib\/photoTrace\/freeTraces\.ts$/,
    /^src\/core\/(storage|sync)\//,
    /^src\/core\/cqrs\/(store\/|subscribers\/libraryPersistence\.ts$)/,
    // Undo and a change of the drawer move bins, and a wrong move loses their places.
    /^src\/core\/cqrs\/(undo|v2\/domain\/drawer)\//,
    /^src\/shared\/utils\/(overhangTrim|stashedBins)\.ts$/,
    /^src\/core\/cqrs\/handlers\/restoreHandlers\.ts$/,
    /^src\/core\/store\/(layoutConflict|library|libraryWrites|openLayoutSaves|settings|settings\.normalize|sharedWithMe|snapshots|syncedSettings)\.ts$/,
    /^src\/core\/api\/share\.ts$/,
    /^src\/liveblocks\.config\.ts$/,
    /^src\/shared\/sync\//,
    /^src\/shared\/hooks\/(openLayoutCatchUp|renameLayout|useCollabSync|useCrossTabSync|useLayoutActivation|useLayoutFolders|useLayoutSwitcher|useLocalStorageCleanup|useSharedWithMe)\.ts$/,
    /^src\/shared\/pwa\/staleRecovery\.ts$/,
    /^src\/shared\/generation\/mesh(Asset|Bytes|Cloud|File|Refs|Store)\.ts$/,
    /^src\/shared\/utils\/validation\w*\.ts$/,
    // A file with the word save, write, or migration in its name, such as useAutoSave.ts.
    /^src\/.*\/(\w*(Save|Write|Migration)|save|write|migration)([A-Z]\w*)?\.ts$/,
    /^src\/shell\/Collab\/CollabProvider\//,
    /^src\/shell\/sync\//,
    /^src\/shell\/Modals\/SettingsModal\/tabs\/StorageTab\//,
    /^src\/features\/[^/]+\/(library|storage|sync)\//,
    /^src\/features\/cloud-share\//,
    /^src\/features\/layout-library\/(hooks|components\/LayoutManagerModal\/ImportView)\//,
    /^src\/features\/layout-library\/components\/LayoutManagerModal\/LayoutManagerModal\.tsx$/,
    /^src\/features\/snapshots\//,
    /^src\/features\/ask-ai\/utils\/(chatHistory|deleteCalls|renameCalls)\.ts$/,
    /^src\/features\/bin-designer\/store\/(versionStore|slices\/persistenceSlice)\.ts$/,
    /^src\/features\/connect\/utils\//,
    /^src\/features\/design-linking\/(domain|events|hooks|store)\//,
    /^src\/features\/labels\/store\/labelListStore\.ts$/,
    /^scripts\/(community-admin|sync-admin)\//,
    /^scripts\/(restore-supporter-messages|seed-supporters)\.ts$/,
  ],
  ci: [
    /^\.github\/(?!ISSUE_TEMPLATE\/)/,
    /^scripts\/factory\//,
    /^scripts\/(check-|vercel-|(core|generator)-reach\.ts$|release-window\.sh$)/,
    /^\.husky\//,
    /^\.claude\/(agents|hooks)\//,
    /^\.claude\/settings[^/]*\.json$/,
    /(^|\/)\.greptile\//,
    /^(\.mcp|\.oxlintrc|knip|release-please-config|vercel)\.json$/,
    /^(eslint|playwright|vitest)[\w.-]*\.config\.[jt]s$/,
    /^eslint-rules\//,
    /^(\.npmrc|Dockerfile|pnpm-workspace\.yaml)$/,
  ],
};

export const isTest = (path: string): boolean =>
  /\.(test|spec|bench|testUtils)\.tsx?$/.test(path) ||
  /(^|\/)(__snapshots__|__tests__|__kernel-tests__|testing)\//.test(path) ||
  /^(e2e|playwright|src\/test)\//.test(path);

/** Prompts, agent definitions and Greptile's rules are Markdown, but agents run them. */
const isProgram = (path: string): boolean =>
  /^(\.github\/factory|\.claude\/agents)\//.test(path) || /(^|\/)\.greptile\//.test(path);

export const isDoc = (path: string): boolean =>
  !isProgram(path) && (path.endsWith('.md') || /^(docs|apps\/docs)\//.test(path));

/**
 * Many hooks and dialogs outside the listed folders save a layout or a design,
 * or bring old stored data to the new form, so a change next to such a call
 * counts too. Git names the function of a change in the hunk header.
 */
const WRITE_CALL =
  /\bmigrate[A-Z]\w*\(|\b(?:branch|clear|copy|create|delete|detach|duplicate|import|move|persist|put|queue|remove|rename|replace|restore|save|store|switch|update|wipe|write)(?:Active|New|Open|Pulled|Remote|Shared|Stored)?(?:ActiveLayout|AllAppData|Archive|Design|Folder|Layout|Library|SharedWithMe|Snapshot|Variant)\w*\(/;
/** A script and not a version: CI runs most checks by the name of their script. Or a limit of size-limit. */
const PACKAGE_CHECK =
  /^[+-]\s*(?:"limit": |"[\w:-]+": "(?![\^~<>=*\d]|(?:workspace|npm|catalog|link|file):))/m;
const COMMENT_LINE = /^[+ -]?\s*(?:\*|\/\/|\/\*)/;

export interface ChangedFile {
  readonly path: string;
  /** The hunks of the change. GitHub leaves them out for a large file. */
  readonly patch: string | null;
}

const writesSavedData = ({ path, patch }: ChangedFile): boolean =>
  /^src\/.*\.tsx?$/.test(path) &&
  (patch === null ||
    patch.split('\n').some((line) => !COMMENT_LINE.test(line) && WRITE_CALL.test(line)));

const changesChecks = ({ path, patch }: ChangedFile): boolean =>
  path === 'package.json' && (patch === null || PACKAGE_CHECK.test(patch));

/** The areas that a change touches, with the files that put it there. Empty when it is not risky. */
export function riskAreas(files: readonly ChangedFile[]): ReadonlyMap<RiskArea, readonly string[]> {
  const code = files.filter((f) => !isTest(f.path) && !isDoc(f.path));
  const listed = (area: RiskArea, path: string): boolean =>
    RISK_PATHS[area].some((r) => r.test(path));
  const hits: readonly [RiskArea, readonly ChangedFile[]][] = [
    ['savedData', code.filter((f) => listed('savedData', f.path) || writesSavedData(f))],
    ['ci', code.filter((f) => listed('ci', f.path) || changesChecks(f))],
  ];
  return new Map(
    hits.flatMap(([area, found]) => (found.length === 0 ? [] : [[area, found.map((f) => f.path)]]))
  );
}
