import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const API = 'api';

const files = new Set(request.files());
const isSource = (path) =>
  path.startsWith(`${API}/`) &&
  /\.ts$/.test(path) &&
  !/\.(test|spec|d)\.ts$/.test(path) &&
  !path.includes('/__');
const read = (path) => readFileSync(join(request.root, path), 'utf8');

// Block and full-line comments only: a `//` inside a string (a URL) must survive.
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '));

// Vercel builds api/ files as functions, except under a `_` segment; only a default-exported handler makes one a route.
const isEndpoint = (path) =>
  isSource(path) &&
  !path.split('/').some((segment) => segment.startsWith('_') || segment.startsWith('.')) &&
  /^export\s+default\b/m.test(scan(path).text);
const routeOf = (path) => `/${path.replace(/\.ts$/, '').replace(/\/index$/, '')}`;

function resolveImport(from, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = normalize(join(dirname(from), specifier)).replace(/\.(m?js|ts)$/, '');
  return [`${base}.ts`, `${base}/index.ts`].find((candidate) => files.has(candidate)) ?? null;
}

const modules = new Map();
function scan(path) {
  if (modules.has(path)) return modules.get(path);
  const text = stripComments(read(path));
  const imports = new Set();
  for (const m of text.matchAll(/(?:\bfrom|\bimport\s*\(?)\s*['"]([^'"]+)['"]/g)) {
    const target = resolveImport(path, m[1]);
    if (target) imports.add(target);
  }
  const env = new Set();
  for (const m of text.matchAll(
    /\benv(?:\.([A-Z][A-Z0-9_]*)|\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\])/g
  ))
    env.add(m[1] ?? m[2]);
  for (const m of text.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)) {
    for (const name of m[1].matchAll(/\b([A-Z][A-Z0-9_]*)\b/g)) env.add(name[1]);
  }
  const info = { text, imports, env };
  modules.set(path, info);
  return info;
}

function reachableEnv(entry) {
  const direct = scan(entry).env;
  const all = new Set(direct);
  const seen = new Set([entry]);
  const queue = [...scan(entry).imports];
  while (queue.length) {
    const next = queue.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    const info = scan(next);
    for (const name of info.env) all.add(name);
    queue.push(...info.imports);
  }
  return { direct, all };
}

const HTTP = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
const METHOD = HTTP.join('|');

function ownMethods(text) {
  const methods = new Set();
  const add = (list) => {
    for (const name of list.matchAll(new RegExp(`\\b(${METHOD})\\b`, 'g'))) methods.add(name[1]);
  };
  for (const m of text.matchAll(new RegExp(`\\[((?:\\s*'(?:${METHOD})'\\s*,?)+)\\]`, 'g')))
    add(m[1]);
  for (const m of text.matchAll(new RegExp(`\\bmethod\\s*[!=]==\\s*'(${METHOD})'`, 'g')))
    methods.add(m[1]);
  for (const m of text.matchAll(/methodNotAllowed\([^,]+,\s*'([^']*)'/g)) add(m[1]);
  if (/switch\s*\(\s*req\.method\s*\)/.test(text)) {
    for (const m of text.matchAll(new RegExp(`case\\s+'(${METHOD})':`, 'g'))) methods.add(m[1]);
  }
  return methods;
}

// A route that only exports a shared factory's handler takes the methods that factory allows.
function methodsOf(path) {
  const { text } = scan(path);
  const methods = ownMethods(text);
  if (methods.size === 0) {
    const exported = text.match(/export\s+default\s+([\s\S]*?);?\s*$/)?.[1] ?? '';
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const names = m[1].split(',').map((n) =>
        n
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)
          .pop()
      );
      const target = resolveImport(path, m[2]);
      if (target && names.some((name) => name && new RegExp(`\\b${name}\\s*\\(`).test(exported))) {
        for (const method of ownMethods(scan(target).text)) methods.add(method);
      }
    }
  }
  return [...methods].sort();
}

function categoryOf(name) {
  if (/_ENABLED$/.test(name)) return 'kill switch';
  if (/_(CAP|LIMIT|MIN_LENGTH|MAX_[A-Z]+|TTL[A-Z_]*)$/.test(name)) return 'limit';
  if (/_STAFF$/.test(name)) return 'staff list';
  if (/^(VERCEL|NODE_ENV$|CI$)/.test(name)) return 'platform';
  if (/(SECRET|TOKEN|SALT|PASSWORD|_KEY$|^REDIS_URL$)/.test(name)) return 'credential';
  return 'config';
}

const ICONS = {
  'kill switch': 'zap',
  limit: 'gauge',
  'staff list': 'users',
  platform: 'cloud',
  credential: 'key-round',
  config: 'setting',
};

// Variables nearly every endpoint reaches through the shared helpers: drawn, they bury the ones that set an endpoint apart.
const shared = new Set(request.inputs?.shared ?? []);
const isShared = (name) => shared.has(name) || categoryOf(name) === 'platform';

function extract() {
  const entities = {};
  const relationships = {};
  for (const path of [...files].filter(isEndpoint).sort()) {
    const route = routeOf(path);
    const id = `endpoint:${route}`;
    const { direct, all } = reachableEnv(path);
    const methods = methodsOf(path);
    entities[id] = {
      kind: 'route',
      label: route,
      data: { icon: 'route', methods, traits: methods.length ? methods : ['methods unknown'] },
      evidence: [{ kind: 'file', source: path }],
    };
    for (const name of [...all].filter((n) => !isShared(n))) {
      const category = categoryOf(name);
      entities[`env:${name}`] ??= {
        kind: 'environment variable',
        label: name,
        data: { icon: ICONS[category], category, traits: [category] },
      };
      relationships[`reads:${id}->env:${name}`] = {
        kind: 'reads',
        from: id,
        to: `env:${name}`,
        ...(direct.has(name) ? {} : { confidence: 'inferred' }),
      };
    }
  }
  return { entities, relationships };
}

result(request.subjectMatches(`${API}/**/*.ts`) ? extract() : { entities: {}, relationships: {} });
