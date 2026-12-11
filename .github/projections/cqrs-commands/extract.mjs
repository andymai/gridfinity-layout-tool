import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const CQRS = 'src/core/cqrs';
const REGISTRY = `${CQRS}/v2/registry.ts`;

const files = request.files();
const sources = files.filter(
  (path) => /\.tsx?$/.test(path) && !/\.(test|spec)\.tsx?$/.test(path) && !path.includes('/__')
);
const read = (path) => readFileSync(join(request.root, path), 'utf8');

// Block and full-line comments only: a `//` inside a string (a URL) must survive.
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '));

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const evidence = (source, text, index) => [
  { kind: 'file', source, location: { line: lineOf(text, index) } },
];

// The literal that follows `marker` up to its first top-level `};`.
function block(text, marker) {
  const start = text.indexOf(marker);
  if (start < 0) return '';
  const end = text.indexOf('\n};', start);
  return text.slice(start, end < 0 ? undefined : end);
}

function matches(text, pattern) {
  return [...text.matchAll(pattern)];
}

function extract() {
  const domainOf = (type) => type.split('.')[0];
  const entities = {};
  const relationships = {};

  function ensureDomain(name) {
    const id = `domain:${name}`;
    entities[id] ??= { kind: 'module', label: name, data: { icon: 'module' } };
    return id;
  }

  function contain(childId, type) {
    const domainId = ensureDomain(domainOf(type));
    relationships[`contains:${domainId}->${childId}`] = {
      kind: 'contains',
      from: domainId,
      to: childId,
    };
  }

  const commands = new Map();
  const events = new Map();

  function command(type) {
    if (!commands.has(type)) commands.set(type, { type, declared: false, evidence: [] });
    return commands.get(type);
  }

  function event(type) {
    if (!events.has(type)) events.set(type, { type, declared: false, evidence: [] });
    return events.get(type);
  }

  for (const path of sources.filter(
    (p) => dirname(p) === `${CQRS}/commands` && basename(p) !== 'index.ts'
  )) {
    const text = stripComments(read(path));
    for (const m of matches(text, /BaseCommand<\s*'([\w.]+)'/g)) {
      const c = command(m[1]);
      c.declared = true;
      c.evidence = evidence(path, text, m.index);
    }
  }

  for (const path of sources.filter(
    (p) => dirname(p) === `${CQRS}/events` && basename(p) !== 'index.ts'
  )) {
    const text = stripComments(read(path));
    for (const m of matches(text, /BaseDomainEvent<\s*'([\w.]+)'/g)) {
      const e = event(m[1]);
      e.declared = true;
      e.evidence = evidence(path, text, m.index);
    }
  }

  // v2: one defineCommand() literal per module, live only if v2/registry.ts wires it.
  const registryText = stripComments(read(REGISTRY));
  const importedModules = new Map();
  for (const m of matches(
    registryText,
    /import\s*\{\s*(\w+)(?:\s+as\s+(\w+))?\s*\}\s*from\s*'\.\/domain\/([\w/]+)'/g
  )) {
    importedModules.set(m[2] ?? m[1], `${CQRS}/v2/domain/${m[3]}`);
  }
  const registeredModules = new Set(
    matches(registryText, /\[(\w+)\.type\]\s*:\s*wrapV2Handler/g)
      .map((m) => importedModules.get(m[1]))
      .filter(Boolean)
  );

  for (const path of sources.filter(
    (p) => p.startsWith(`${CQRS}/v2/domain/`) && !basename(p).startsWith('_')
  )) {
    const text = stripComments(read(path));
    for (const def of text.split('defineCommand(').slice(1)) {
      const type = def.match(/\btype:\s*'([\w.]+)'/)?.[1];
      if (!type) continue;
      const c = command(type);
      c.implementation = registeredModules.has(path.replace(/\.tsx?$/, ''))
        ? 'v2'
        : 'v2 (unregistered)';
      c.aggregate = def.match(/\baggregate:\s*'(\w+)'/)?.[1];
      c.emits = [def.match(/\bemitted:\s*'([\w.]+)'/)?.[1]].filter(Boolean);
      if (!c.evidence.length) c.evidence = [{ kind: 'file', source: path }];
    }
  }

  // v1: handler modules map a command type to a function whose body builds the events.
  for (const path of sources.filter(
    (p) => dirname(p) === `${CQRS}/handlers` && /Handlers\.ts$/.test(p)
  )) {
    const text = stripComments(read(path));
    for (const m of matches(text, /^\s*'([\w.]+)':\s*(\w+),?\s*$/gm)) {
      const [, type, fn] = m;
      const start = text.search(new RegExp(`function\\s+${fn}\\s*[(<]`));
      if (start < 0) continue;
      const end = text.indexOf('\n}', start);
      const body = text.slice(start, end < 0 ? undefined : end);
      const c = command(type);
      if (c.implementation?.startsWith('v2')) continue;
      c.implementation = 'v1';
      c.emits = [...new Set(matches(body, /\btype:\s*'([\w.]+)'\s*as const/g).map((e) => e[1]))];
    }
  }

  const middlewareText = stripComments(read(`${CQRS}/middleware/middlewareConfig.ts`));
  const profileFlags = new Map(
    matches(
      block(middlewareText, 'const PROFILES'),
      /(\w+):\s*\{\s*validation:\s*(true|false),\s*undo:\s*(true|false)\s*\}/g
    ).map((m) => [m[1], { validation: m[2] === 'true', undo: m[3] === 'true' }])
  );
  const profiles = new Map(
    matches(block(middlewareText, 'COMMAND_PROFILES'), /'([\w.]+)':\s*'(\w+)'/g).map((m) => [
      m[1],
      m[2],
    ])
  );

  const toasts = new Map(
    matches(
      block(stripComments(read(`${CQRS}/commandDescriptions.ts`)), 'DESCRIPTIONS'),
      /'([\w.]+)':\s*'([\w.]+)'/g
    ).map((m) => [m[1], m[2]])
  );

  const schemas = new Set(
    matches(
      block(stripComments(read(`${CQRS}/validation/schemas.ts`)), 'COMMAND_SCHEMAS'),
      /^\s*'([\w.]+)':/gm
    ).map((m) => m[1])
  );

  const versions = new Map(
    matches(
      block(stripComments(read(`${CQRS}/versioning/eventVersions.ts`)), 'CURRENT_EVENT_VERSIONS'),
      /'([\w.]+)':\s*(\d+)/g
    ).map((m) => [m[1], Number(m[2])])
  );

  const replayed = new Set(
    matches(stripComments(read(`${CQRS}/projection/replay.ts`)), /case\s+'([\w.]+)':/g).map(
      (m) => m[1]
    )
  );

  for (const c of commands.values()) {
    const id = `command:${c.type}`;
    const profile = profiles.get(c.type) ?? null;
    const flags = profileFlags.get(profile) ?? { validation: false, undo: false };
    const traits = [c.implementation ?? 'no handler'];
    if (flags.undo) traits.push('undo');
    if (flags.validation && schemas.has(c.type)) traits.push('validated');
    if (flags.validation && !schemas.has(c.type)) traits.push('no schema');
    if (!c.declared) traits.push('not in CommandType');
    entities[id] = {
      kind: 'command',
      label: c.type,
      data: {
        icon: 'command',
        implementation: c.implementation ?? null,
        aggregate: c.aggregate ?? null,
        profile,
        undoToast: toasts.get(c.type) ?? null,
        traits,
      },
      evidence: c.evidence,
    };
    contain(id, c.type);
    for (const emitted of c.emits ?? []) event(emitted);
  }

  // Subscribers anywhere in src/: the bus fans events out to them, so they read as the far end of each flow.
  const subscribers = new Map();
  for (const path of sources.filter((p) => p.startsWith('src/') && !p.startsWith(`${CQRS}/bus/`))) {
    const raw = read(path);
    if (!raw.includes('subscribe(')) continue;
    const text = stripComments(raw);
    for (const m of matches(text, /\bsubscribe\(\s*'([a-z]+\.[A-Za-z]+)'/g)) {
      if (!subscribers.has(path))
        subscribers.set(path, { events: new Set(), evidence: evidence(path, text, m.index) });
      subscribers.get(path).events.add(m[1]);
      event(m[1]);
    }
  }

  for (const e of events.values()) {
    const id = `event:${e.type}`;
    const version = versions.get(e.type);
    const traits = [version === undefined ? 'no version' : `schema v${version}`];
    if (replayed.has(e.type)) traits.push('replayed');
    if (!e.declared) traits.push('not in DomainEventType');
    entities[id] = {
      kind: 'event',
      label: e.type,
      data: {
        icon: 'event',
        schemaVersion: version ?? null,
        replayed: replayed.has(e.type),
        traits,
      },
      evidence: e.evidence.length ? e.evidence : undefined,
    };
    contain(id, e.type);
  }

  for (const c of commands.values()) {
    for (const emitted of c.emits ?? []) {
      const from = `command:${c.type}`;
      const to = `event:${emitted}`;
      relationships[`emits:${from}->${to}`] = { kind: 'emits', from, to };
    }
  }

  for (const [path, s] of subscribers) {
    const slice = path
      .replace(/^src\//, '')
      .split('/')
      .slice(0, path.startsWith('src/features/') ? 2 : 3)
      .join('/');
    const id = `subscriber:${path.replace(/\.tsx?$/, '')}`;
    const name = basename(path).replace(/\.tsx?$/, '');
    entities[id] = {
      kind: 'subscriber',
      label: ['index', 'subscribers'].includes(name)
        ? `${basename(dirname(path))} subscribers`
        : name,
      data: { icon: 'plugin', slice, traits: [slice] },
      evidence: s.evidence,
    };
    for (const type of s.events) {
      const from = `event:${type}`;
      relationships[`notifies:${from}->${id}`] = { kind: 'notifies', from, to: id };
    }
  }

  for (const entity of Object.values(entities)) {
    if (entity.evidence === undefined) delete entity.evidence;
  }

  return { entities, relationships };
}

result(request.subjectExists(REGISTRY) ? extract() : { entities: {}, relationships: {} });
