import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const SRC = 'src';
const HELPER = `${SRC}/shared/utils/lazyWithRetry.ts`;
const ROUTES = `${SRC}/App.lazyComponents.ts`;

const files = [...request.files()];
const isSource = (path) =>
  path.startsWith(`${SRC}/`) &&
  /\.tsx?$/.test(path) &&
  !/\.(test|spec|d)\.tsx?$/.test(path) &&
  !path.includes('/__') &&
  !path.startsWith(`${SRC}/test/`) &&
  path !== HELPER;
const read = (path) => readFileSync(join(request.root, path), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Block and full-line comments only: a `//` inside a string must survive. Blanked, not removed, so lines still count.
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '));

// `const X = lazyWithRetry(() => import('…'))`, and a loader that wraps it: `const load = () => lazyWithRetry(…)`.
const CALL =
  /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:\(\s*\)\s*=>\s*)?lazyWithRetry\s*\(\s*\(\s*\)\s*=>\s*import\s*\(\s*['"]([^'"]+)['"]/g;

function resolve(from, specifier) {
  if (specifier.startsWith('@/')) return `${SRC}/${specifier.slice(2)}`;
  if (specifier.startsWith('.')) return normalize(join(dirname(from), specifier));
  return null;
}

function sliceOf(target) {
  const parts = (target ?? '').split('/');
  if (parts[0] !== SRC || parts.length < 2) return 'external';
  if (parts[1] === 'features' && parts[2]) return `features/${parts[2]}`;
  return parts[1].replace(/\.tsx?$/, '');
}

function routeFlags() {
  if (!files.includes(ROUTES)) return new Map();
  const text = stripComments(read(ROUTES));
  const body = text.match(/function\s+routePage\s*\([\s\S]*?\n\}/)?.[0] ?? '';
  const flags = new Map();
  for (const m of body.matchAll(/if\s*\(\s*\w+\.(\w+)\s*\)\s*return\s*\{\s*Page\s*:\s*(\w+)/g))
    flags.set(m[2], m[1]);
  return flags;
}

function extract() {
  const entities = {};
  const relationships = {};
  const pages = routeFlags();
  for (const path of files.filter(isSource).sort()) {
    const raw = read(path);
    if (!raw.includes('lazyWithRetry')) continue;
    const text = stripComments(raw);
    for (const m of text.matchAll(CALL)) {
      const [, name, source] = m;
      const slice = sliceOf(resolve(path, source));
      const route = path === ROUTES ? pages.get(name) : undefined;
      const id = `lazy:${path}#${name}`;
      entities[id] = {
        kind: route ? 'page' : 'lazy component',
        label: name,
        data: {
          icon: route ? 'browser' : 'package',
          source,
          file: path,
          ...(route ? { route, traits: ['page'] } : {}),
        },
        evidence: [{ kind: 'file', source: path, location: { line: lineOf(text, m.index) } }],
      };
      const module = `module:${slice}`;
      entities[module] ??= { kind: 'module', label: slice, data: { icon: 'module' } };
      relationships[`contains:${module}->${id}`] = { kind: 'contains', from: module, to: id };
    }
  }
  return { entities, relationships };
}

const present = request.subjectMatches(`${SRC}/**/*.ts`) || request.subjectMatches(`${SRC}/**/*.tsx`);
result(present ? extract() : { entities: {}, relationships: {} });
