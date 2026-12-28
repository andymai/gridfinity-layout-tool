import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DESIGNER_CHUNKS,
  DESIGNER_ROOTS,
  SHARED_FILES,
  designerChunks,
  sharedFile,
  startupModules,
  type DesignerChunk,
  type DesignerChunkRule,
  type ModuleGraph,
} from './vite-chunk-groups';

interface Node {
  readonly imports?: readonly string[];
  readonly lazy?: readonly string[];
  readonly bytes?: number;
}

function graphOf(nodes: Record<string, Node>): ModuleGraph {
  const infos = new Map(
    Object.entries(nodes).map(([id, node]) => [
      id,
      {
        importedIds: node.imports ?? [],
        dynamicallyImportedIds: node.lazy ?? [],
        code: 'x'.repeat(node.bytes ?? 10),
      },
    ])
  );
  return { getModuleInfo: (id) => infos.get(id) ?? null };
}

const RULE: DesignerChunkRule = {
  entry: 'entry',
  designerRoots: ['designer', 'barrel'],
  startRoots: ['linkDialogs'],
  shellRoots: ['settings', 'phoneShell'],
  threeStack: /^three\//,
  lightSurfaceBytes: 100,
};

const APP: Record<string, Node> = {
  entry: {
    imports: ['core'],
    lazy: ['designer', 'linkDialogs', 'settings', 'phoneShell', 'exportDialog', 'baseplate'],
  },
  core: {},
  designer: {
    imports: [
      'core',
      'startUtil',
      'shellUtil',
      'phoneHeader',
      'lightUtil',
      'heavyUtil',
      'canvas',
      'designerOnly',
    ],
  },
  barrel: { imports: ['core', 'startUtil', 'barrelUtil'] },
  linkDialogs: { imports: ['barrel'] },
  settings: { imports: ['barrel', 'shellUtil'] },
  phoneShell: { imports: ['phoneHeader'] },
  exportDialog: { imports: ['lightUtil'] },
  baseplate: { imports: ['heavyUtil', 'sceneUtil'] },
  startUtil: {},
  barrelUtil: {},
  shellUtil: {},
  phoneHeader: {},
  lightUtil: { imports: ['shellUtil'], bytes: 20 },
  heavyUtil: { imports: ['lightUtil', 'core'], bytes: 500 },
  canvas: { imports: ['three/core', 'sceneUtil'] },
  sceneUtil: { imports: ['three/core'] },
  'three/core': {},
  designerOnly: {},
};

describe('designerChunks', () => {
  it('puts each shared module in the file of its lightest other user', () => {
    expect(Object.fromEntries(designerChunks(graphOf(APP), RULE))).toEqual({
      barrel: 'designer-start',
      barrelUtil: 'designer-start',
      startUtil: 'designer-start',
      shellUtil: 'designer-shell',
      phoneHeader: 'designer-shell',
      lightUtil: 'designer-light',
      heavyUtil: 'designer-shared',
    });
  });

  it('calls a surface light only below the byte limit', () => {
    const chunks = designerChunks(graphOf(APP), { ...RULE, lightSurfaceBytes: 1000 });
    expect(chunks.get('heavyUtil')).toBe('designer-light');
  });

  it('does not count the start and shell files in the size of a surface', () => {
    const app: Record<string, Node> = {
      ...APP,
      startUtil: { bytes: 5000 },
      shellUtil: { bytes: 5000 },
      exportDialog: { imports: ['startUtil', 'shellUtil', 'lightUtil'] },
    };
    expect(designerChunks(graphOf(app), RULE).get('lightUtil')).toBe('designer-light');
  });

  it('leaves out startup code, designer-only code and all that needs three.js', () => {
    const chunks = designerChunks(graphOf(APP), RULE);
    for (const id of ['core', 'designerOnly', 'canvas', 'sceneUtil', 'three/core', 'designer']) {
      expect(chunks.has(id), id).toBe(false);
    }
  });

  it('returns no chunks for a graph without the entry', () => {
    expect(designerChunks(graphOf({}), RULE).size).toBe(0);
  });

  it('never lets a file import from a file below it, on random graphs', () => {
    const rank = (chunk: DesignerChunk | undefined): number =>
      chunk === undefined ? Infinity : DESIGNER_CHUNKS.indexOf(chunk);
    const seen = new Set<DesignerChunk>();

    for (let seed = 1; seed <= 300; seed++) {
      let state = seed;
      const random = (limit: number): number => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state % limit;
      };
      const ids = Array.from({ length: 36 }, (_, index) =>
        index % 9 === 8 ? `three/m${index}` : `m${index}`
      );
      const pick = (count: number): string[] =>
        Array.from({ length: count }, () => ids[random(ids.length)] ?? 'm0');
      const nodes: Record<string, Node> = {};
      for (const id of ids) {
        nodes[id] = { imports: pick(random(4)), lazy: pick(random(3)), bytes: 10 + random(60) };
      }
      const graph = graphOf(nodes);
      const rule: DesignerChunkRule = {
        entry: 'm0',
        designerRoots: ['m1'],
        startRoots: pick(1),
        shellRoots: pick(2),
        threeStack: /^three\//,
        lightSurfaceBytes: 150,
      };

      const chunks = designerChunks(graph, rule);
      const startup = startupModules(graph, 'm0');
      for (const [id, chunk] of chunks) {
        seen.add(chunk);
        expect(startup.has(id), `seed ${seed}: ${id} is startup code`).toBe(false);
        for (const imported of nodes[id]?.imports ?? []) {
          expect(rule.threeStack.test(imported), `seed ${seed}: ${id} needs three.js`).toBe(false);
          const allowed = startup.has(imported) || rank(chunks.get(imported)) <= rank(chunk);
          expect(allowed, `seed ${seed}: ${id} (${chunk}) imports ${imported}`).toBe(true);
        }
      }
    }

    expect([...seen].sort()).toEqual([...DESIGNER_CHUNKS].sort());
  });
});

describe('sharedFile and the designer roots', () => {
  const pathOf = (module: string): string =>
    fileURLToPath(new URL(`../${module}`, import.meta.url));

  it.each([
    ['src/shell/sync/unfinishedDeletion.ts', 'small-shared'],
    ['src/shared/schema/settingsCatalog.ts', 'settings-shared'],
    ['src/shared/hooks/useLayoutFolders.ts', 'settings-shared'],
    ['src/shared/utils/folderKinds.ts', 'settings-shared'],
  ])('keeps %s in %s', (module, file) => {
    expect(sharedFile(pathOf(module))).toBe(file);
  });

  it('finds a module by a Windows path too', () => {
    expect(sharedFile('C:\\repo\\src\\shared\\hooks\\useLayoutFolders.ts')).toBe('settings-shared');
  });

  it('leaves a module out of them that is not in a list', () => {
    expect(sharedFile(pathOf('src/shared/hooks/useScanLaunch.ts'))).toBeNull();
    expect(sharedFile(pathOf('src/features/layers/helpEntries.ts'))).toBeNull();
  });

  it('puts the scan hook with the shell file, which each of its users loads', () => {
    const scanHook = 'src/shared/hooks/useScanLaunch.ts';
    const app: Record<string, Node> = {
      ...APP,
      settings: { imports: ['barrel', 'shellUtil', scanHook] },
      [scanHook]: { imports: ['core', 'shellUtil'] },
    };
    const designerRoots = [...RULE.designerRoots, ...DESIGNER_ROOTS];
    expect(designerChunks(graphOf(app), { ...RULE, designerRoots }).get(scanHook)).toBe(
      'designer-shell'
    );
  });

  // A module that moved matches nothing, and the build then gives it its own file again.
  it.each([...DESIGNER_ROOTS, ...Object.values(SHARED_FILES).flat()])('finds %s', (module) => {
    expect(existsSync(pathOf(module))).toBe(true);
  });
});
