interface GraphModule {
  readonly importedIds: readonly string[];
  readonly dynamicallyImportedIds: readonly string[];
  readonly code: string | null;
}

export interface ModuleGraph {
  getModuleInfo: (id: string) => GraphModule | null;
}

export const DESIGNER_CHUNKS = [
  'designer-start',
  'designer-shell',
  'designer-light',
  'designer-shared',
] as const;
export type DesignerChunk = (typeof DESIGNER_CHUNKS)[number];

export interface DesignerChunkRule {
  readonly entry: string;
  readonly designerRoots: readonly string[];
  /** Lazy surfaces that the app mounts at every start. */
  readonly startRoots: readonly string[];
  /** Lazy surfaces that every visitor downloads: the precache and the phone shell. */
  readonly shellRoots: readonly string[];
  readonly threeStack: RegExp;
  /** A surface is light when it needs less than this much shared source beyond the files above. */
  readonly lightSurfaceBytes: number;
}

function staticClosure(graph: ModuleGraph, roots: readonly string[]): Set<string> {
  const modules = new Set<string>();
  const queue = [...roots];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (modules.has(id)) continue;
    modules.add(id);
    queue.push(...(graph.getModuleInfo(id)?.importedIds ?? []));
  }
  return modules;
}

// Every module that the entry imports statically runs on first paint, so
// splitting those modules apart saves no bytes. It only adds requests, and
// Vercel bills each request, a CDN cache hit too. Left to automatic chunking,
// they split into one file for each set of lazy routes that share them.
// The set is cached on the entry's module info, which the chunking context
// reuses for one chunking pass only.
const startupSets = new WeakMap<GraphModule, Set<string>>();

export function startupModules(graph: ModuleGraph, entry: string): Set<string> {
  const info = graph.getModuleInfo(entry);
  if (!info) return new Set();
  const cached = startupSets.get(info);
  if (cached) return cached;
  const modules = staticClosure(graph, [entry]);
  startupSets.set(info, modules);
  return modules;
}

// A designer visit loads the designer's whole static graph, and automatic
// chunking makes one file for each set of lazy surfaces that share a module
// with the designer. The split by who else needs a module keeps designer code
// away from a surface that does not run it.
// Each set is closed under static imports once the startup modules are added,
// and a set imports only from the sets before it in DESIGNER_CHUNKS, so the
// files cannot form an import cycle. A module that needs three.js stays out:
// a surface that draws nothing would load the 3D stack with it.
const designerChunkMaps = new WeakMap<GraphModule, Map<string, DesignerChunk>>();

export function designerChunks(
  graph: ModuleGraph,
  rule: DesignerChunkRule
): Map<string, DesignerChunk> {
  const entry = graph.getModuleInfo(rule.entry);
  if (!entry) return new Map();
  const cached = designerChunkMaps.get(entry);
  if (cached) return cached;

  const designer = staticClosure(graph, rule.designerRoots);
  const importers = new Map<string, string[]>();
  for (const id of designer) {
    for (const imported of graph.getModuleInfo(id)?.importedIds ?? []) {
      importers.set(imported, [...(importers.get(imported) ?? []), id]);
    }
  }
  const needsThree = new Set<string>();
  const queue = [...designer].filter((id) => rule.threeStack.test(id));
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (needsThree.has(id)) continue;
    needsThree.add(id);
    queue.push(...(importers.get(id) ?? []));
  }

  const outside = new Set<string>();
  const surfaces = new Set<string>();
  queue.push(rule.entry);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (outside.has(id)) continue;
    outside.add(id);
    const info = graph.getModuleInfo(id);
    queue.push(...(info?.importedIds ?? []));
    for (const lazy of info?.dynamicallyImportedIds ?? []) {
      if (rule.designerRoots.includes(lazy)) continue;
      surfaces.add(lazy);
      queue.push(lazy);
    }
  }

  const startup = startupModules(graph, rule.entry);
  const shared = new Set(
    [...designer].filter((id) => outside.has(id) && !needsThree.has(id) && !startup.has(id))
  );
  const sharedWith = (roots: readonly string[]): string[] =>
    [...staticClosure(graph, roots)].filter((id) => shared.has(id));

  const chunks = new Map<string, DesignerChunk>();
  for (const id of sharedWith(rule.startRoots)) chunks.set(id, 'designer-start');
  for (const id of sharedWith(rule.shellRoots)) {
    if (!chunks.has(id)) chunks.set(id, 'designer-shell');
  }
  const everyVisitorHas = new Set(chunks.keys());
  for (const surface of surfaces) {
    const needs = sharedWith([surface]).filter((id) => !everyVisitorHas.has(id));
    const bytes = needs.reduce((sum, id) => sum + (graph.getModuleInfo(id)?.code?.length ?? 0), 0);
    if (bytes >= rule.lightSurfaceBytes) continue;
    for (const id of needs) if (!chunks.has(id)) chunks.set(id, 'designer-light');
  }
  for (const id of shared) if (!chunks.has(id)) chunks.set(id, 'designer-shared');

  designerChunkMaps.set(entry, chunks);
  return chunks;
}

/** The `designerRoots` of the rule in vite.config.ts. */
export const DESIGNER_ROOTS = [
  'src/shell/DesignerRoute/DesignerRoute.tsx',
  'src/features/bin-designer/components/DesignerPage/index.ts',
  // The designer imports neither its own barrel nor this hook. Left out, the hook, the
  // barrel and the few small modules that only the barrel reaches would be files of their own.
  'src/features/bin-designer/index.ts',
  'src/shared/hooks/useScanLaunch.ts',
] as const;

/**
 * Small modules that a precached surface shares with other lazy surfaces, by the file
 * that holds them. The bundler also puts what they import in that file. Add a module only
 * where no surface then loads one more file. Every start of the app loads `small-shared`
 * (the scan page does not), and the startup limit does not count it. So a module that a
 * start does not need goes in the other file.
 */
export const SHARED_FILES = {
  'small-shared': [
    'src/shared/utils/shortcutKeys.ts',
    'src/shared/printSettings/priceChange.ts',
    'src/shell/sync/unfinishedDeletion.ts',
    'src/features/bin-designer/helpEntries.ts',
    'src/features/baseplate/helpEntries.ts',
    'src/features/baseplate/utils/showBaseplateSettings.ts',
    'src/features/design-linking/domain/resizeSupport.ts',
  ],
  'settings-shared': [
    'src/shared/schema/settingsCatalog.ts',
    'src/shared/hooks/useLayoutFolders.ts',
    'src/shared/utils/folderKinds.ts',
  ],
} as const;

export function sharedFile(id: string): string | null {
  const path = id.replaceAll('\\', '/');
  for (const [file, modules] of Object.entries(SHARED_FILES)) {
    if (modules.some((module) => path.endsWith(`/${module}`))) return file;
  }
  return null;
}
