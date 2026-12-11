import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const MCP = 'api/_lib/mcp';
const ASK = 'api/_lib/docsAsk';
const ASK_FILES = [`${ASK}/tools.ts`, `${ASK}/clientTools.ts`];
const AGENT = '../agent/index.js';
// Result plumbing, not a core that does the tool's work.
const PLUMBING = new Set(['ok', 'err', 'isOk', 'isErr']);
const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

const files = new Set(request.files());
const read = (path) => readFileSync(join(request.root, path), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const evidence = (source, text, index) => [
  { kind: 'file', source, location: { line: lineOf(text, index) } },
];

const CLOSER = { '(': ')', '[': ']', '{': '}' };

function skipString(text, start) {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') i += 2;
    else if (c === quote) return i;
    else if (quote === '`' && c === '$' && text[i + 1] === '{') i = matchClose(text, i + 1) + 1;
    else i += 1;
  }
  return text.length;
}

// Index of the bracket that closes the one at `open`, past strings, templates and comments.
function matchClose(text, open) {
  const stack = [];
  let i = open;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') i = skipString(text, i);
    else if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i) - 1;
    else if (c === '/' && text[i + 1] === '*') i = text.indexOf('*/', i) + 1;
    else if (CLOSER[c]) stack.push(CLOSER[c]);
    else if (c === ')' || c === ']' || c === '}') {
      stack.pop();
      if (stack.length === 0) return i;
    }
    if (i < 0) return text.length;
    i += 1;
  }
  return text.length;
}

// Value names imported from the agent barrel: the cores a tool can call.
function agentImports(text) {
  const names = new Set();
  const pattern = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(pattern)) {
    if (m[1] || m[3] !== AGENT) continue;
    for (const part of m[2].split(',')) {
      const spec = part.trim();
      if (!spec || spec.startsWith('type ')) continue;
      const local = spec.split(/\s+as\s+/).pop();
      if (!PLUMBING.has(local) && !/^[A-Z][A-Z0-9_]*$/.test(local)) names.add(local);
    }
  }
  return names;
}

// A core is called, or handed on as a callback (`list.map(describeProposal)`).
function coresIn(text, imports) {
  const found = new Set();
  for (const name of imports) {
    if (new RegExp(`\\b${name}\\s*\\(|\\(\\s*${name}\\s*[),]`).test(text)) found.add(name);
  }
  return found;
}

function objectAt(text, open) {
  return text.slice(open + 1, matchClose(text, open));
}

function constObject(text, name) {
  const m = new RegExp(`\\bconst\\s+${name}\\s*=\\s*\\{`).exec(text);
  return m ? objectAt(text, m.index + m[0].length - 1) : '';
}

// The hints of an `annotations` literal, following spreads of the file's own constants in order.
function hints(text, body, seen = new Set()) {
  const set = {};
  for (const part of body.split(',')) {
    const spread = part.trim().match(/^\.\.\.\s*([A-Za-z_$][\w$]*)$/);
    if (spread && !seen.has(spread[1])) {
      Object.assign(set, hints(text, constObject(text, spread[1]), new Set([...seen, spread[1]])));
      continue;
    }
    const entry = part.trim().match(/^(\w+)\s*:\s*(true|false)$/);
    if (entry && HINTS.includes(entry[1])) set[entry[1]] = entry[2] === 'true';
  }
  return set;
}

const stringValue = (text, key) =>
  text.match(new RegExp(`\\b${key}\\s*:\\s*(['"\`])((?:\\\\.|(?!\\1).)*)\\1`))?.[2] ?? null;

function mcpTools() {
  const tools = [];
  const sources = [...files]
    .filter((path) => path.startsWith(`${MCP}/`) && /^[^/]+\.ts$/.test(path.slice(MCP.length + 1)))
    .filter((path) => !/\.(test|spec|d)\.ts$/.test(path))
    .sort();
  for (const path of sources) {
    const text = read(path);
    const imports = agentImports(text);
    // A literal first argument: the wrappers in toolGuard.ts and scopeGate.ts pass a variable.
    for (const m of text.matchAll(/\bregisterTool\(\s*'([a-z0-9_]+)'/g)) {
      const open = m.index + m[0].indexOf('(');
      const call = text.slice(open, matchClose(text, open) + 1);
      const annotations = /\bannotations\s*:\s*\{/.exec(call);
      const set = annotations
        ? hints(text, objectAt(call, annotations.index + annotations[0].length - 1))
        : {};
      tools.push({
        name: m[1],
        title: stringValue(call, 'title'),
        traits: HINTS.filter((hint) => set[hint] === true),
        cores: coresIn(call, imports),
        evidence: evidence(path, text, m.index),
      });
    }
  }
  return tools;
}

const namesIn = (condition) =>
  [...condition.matchAll(/\bname\s*===\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);

// The `if (name === '…') { … }` blocks of `text`, each with the tool names of its condition.
function nameBlocks(text) {
  const blocks = [];
  for (const m of text.matchAll(/\bif\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const close = matchClose(text, open);
    const names = namesIn(text.slice(open, close));
    if (names.length === 0) continue;
    const brace = text.slice(close + 1).search(/\S/) + close + 1;
    if (text[brace] !== '{') continue;
    const end = matchClose(text, brace);
    blocks.push({ names, start: m.index, end, body: text.slice(brace, end + 1) });
  }
  return blocks;
}

function localFunctions(text) {
  const functions = new Map();
  for (const m of text.matchAll(/^(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) {
    const params = m.index + m[0].length - 1;
    const brace = text.indexOf('{', matchClose(text, params));
    functions.set(m[1], text.slice(brace, matchClose(text, brace) + 1));
  }
  return functions;
}

// The cores each Ask AI tool's handler calls. A block that hands off to a local
// dispatcher (`runCalculator(name, input)`) gives the tool that dispatcher's own
// block, or else the code that no block in the dispatcher claims.
function askHandlers(text) {
  const imports = agentImports(text);
  const functions = localFunctions(text);
  const cores = new Map();
  const add = (name, found) => {
    if (!cores.has(name)) cores.set(name, new Set());
    for (const core of found) cores.get(name).add(core);
  };
  function visit(body, names, seen) {
    for (const name of names) add(name, coresIn(body, imports));
    for (const [fn, fnBody] of functions) {
      if (seen.has(fn) || !new RegExp(`\\b${fn}\\s*\\(`).test(body)) continue;
      const inner = nameBlocks(fnBody);
      const claimed = new Set(inner.flatMap((block) => block.names));
      let rest = fnBody;
      for (const block of [...inner].sort((a, b) => b.start - a.start)) {
        rest = rest.slice(0, block.start) + rest.slice(block.end + 1);
        const own = block.names.filter((name) => names.includes(name));
        if (own.length) visit(block.body, own, new Set([...seen, fn]));
      }
      const unclaimed = names.filter((name) => !claimed.has(name));
      if (unclaimed.length) visit(rest, unclaimed, new Set([...seen, fn]));
    }
  }
  for (const block of nameBlocks(text)) visit(block.body, block.names, new Set());
  return cores;
}

function askTools() {
  const tools = new Map();
  for (const path of ASK_FILES.filter((p) => files.has(p))) {
    const text = read(path);
    for (const m of text.matchAll(/\bname\s*:\s*'([a-z0-9_]+)'/g)) {
      if (!tools.has(m[1]))
        tools.set(m[1], { name: m[1], cores: new Set(), evidence: evidence(path, text, m.index) });
    }
  }
  const runner = `${ASK}/tools.ts`;
  if (files.has(runner)) {
    for (const [name, cores] of askHandlers(read(runner))) {
      const tool = tools.get(name);
      if (tool) for (const core of cores) tool.cores.add(core);
    }
  }
  return [...tools.values()];
}

function extract() {
  const entities = {};
  const relationships = {};
  const boundary = (id, label) => {
    entities[id] ??= { kind: 'module', label, data: { icon: 'module' } };
    return id;
  };
  const contain = (parent, child) => {
    relationships[`contains:${parent}->${child}`] = { kind: 'contains', from: parent, to: child };
  };
  const core = (name) => {
    const id = `core:${name}`;
    entities[id] ??= { kind: 'core', label: name, data: { icon: 'function' } };
    contain(boundary('module:cores', 'Agent cores (src/agent)'), id);
    return id;
  };
  const tool = (prefix, assistant, t, data) => {
    const id = `${prefix}:${t.name}`;
    entities[id] = { kind: assistant.kind, label: t.name, data, evidence: t.evidence };
    contain(boundary(`module:${prefix}`, assistant.label), id);
    for (const name of [...t.cores].sort()) {
      const target = core(name);
      relationships[`calls:${id}->${target}`] = { kind: 'calls', from: id, to: target };
    }
  };

  const mcp = { kind: 'MCP tool', label: 'MCP server tools' };
  for (const t of mcpTools()) {
    tool('mcp', mcp, t, {
      icon: 'tool',
      ...(t.title === null ? {} : { title: t.title }),
      traits: t.traits,
    });
  }
  const ask = { kind: 'Ask AI tool', label: 'Ask AI tools' };
  for (const t of askTools()) tool('ask', ask, t, { icon: 'sparkle' });
  return { entities, relationships };
}

const present =
  request.subjectMatches(`${MCP}/*.ts`) || ASK_FILES.some((path) => request.subjectExists(path));
result(present ? extract() : { entities: {}, relationships: {} });
