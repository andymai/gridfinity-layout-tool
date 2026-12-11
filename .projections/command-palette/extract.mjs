import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const COMMANDS = 'src/features/command-palette/commands.ts';
const HANDLERS =
  'src/features/command-palette/components/CommandPalette/commandPaletteActionHandlers.ts';
const CONSTANTS = 'src/core/constants.ts';

const files = new Set(request.files());
const read = (path) => (files.has(path) ? readFileSync(join(request.root, path), 'utf8') : '');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Block and line comments, blanked so lines still count. Line comments only after whitespace or at line start, so `'//'` in a string survives.
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '));

function literalAfter(text, start, open, close) {
  const from = text.indexOf(open, start);
  if (from < 0) return null;
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === open) depth += 1;
    else if (text[i] === close && --depth === 0)
      return { body: text.slice(from + 1, i), at: from + 1 };
  }
  return null;
}

function topLevelObjects(body) {
  const objects = [];
  let depth = 0;
  let begin = -1;
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '{' && depth++ === 0) begin = i;
    else if (body[i] === '}' && --depth === 0)
      objects.push({ text: body.slice(begin, i + 1), at: begin });
  }
  return objects;
}

const stringValue = (text, key) =>
  text.match(new RegExp(`\\b${key}\\s*:\\s*['"]([^'"]*)['"]`))?.[1];

function shortcutKeys() {
  const text = stripComments(read(CONSTANTS));
  const decl = text.search(/export\s+const\s+SHORTCUTS\s*=/);
  if (decl < 0) return new Map();
  const block = literalAfter(text, decl, '{', '}');
  const keys = new Map();
  for (const m of (block?.body ?? '').matchAll(
    /\b([A-Z][A-Z0-9_]*)\s*:\s*(\[[^\]]*\]|'[^']*'|"[^"]*")/g
  )) {
    const strings = [...m[2].matchAll(/['"]([^'"]*)['"]/g)].map((s) => s[1]);
    keys.set(m[1], m[2].startsWith('[') ? strings : strings[0]);
  }
  return keys;
}

function categoryOrder(text) {
  const decl = text.search(/export\s+const\s+CATEGORY_ORDER\b/);
  if (decl < 0) return [];
  const list = literalAfter(text, text.indexOf('=', decl), '[', ']');
  return [...(list?.body ?? '').matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

const OPENERS = '([{';
const CLOSERS = ')]}';

function outerLevel(body) {
  let depth = 0;
  let kept = '';
  for (const char of body) {
    if (CLOSERS.includes(char)) depth -= 1;
    kept += depth === 0 || char === '\n' ? char : ' ';
    if (OPENERS.includes(char)) depth += 1;
  }
  return kept;
}

// Only the `Record<string, ActionHandler>` literals: other objects in the hook, such as
// the history-store selection, share key names like `undo` with commands.
function handledIds() {
  const text = stripComments(read(HANDLERS));
  const ids = new Set();
  for (const decl of text.matchAll(/:\s*Record<\s*string\s*,\s*ActionHandler\s*>\s*=\s*\{/g)) {
    const record = literalAfter(text, decl.index + decl[0].length - 1, '{', '}');
    const keys = outerLevel(record?.body ?? '');
    for (const m of keys.matchAll(/^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$-]*))\s*:/gm))
      ids.add(m[1] ?? m[2] ?? m[3]);
  }
  return ids;
}

function shortcutOf(command, keys) {
  const block = command.match(/\bshortcut\s*:\s*\{([^}]*)\}/)?.[1];
  if (!block) return {};
  const keysExpr = block.match(/\bkeys\s*:\s*([^,]+?)\s*(?:,|$)/)?.[1] ?? '';
  const constant = keysExpr.match(/\bSHORTCUTS\.([A-Z][A-Z0-9_]*)/)?.[1];
  const literal = keysExpr.match(/^['"]([^'"]*)['"]$/)?.[1];
  return {
    ...(constant ? { shortcut: `SHORTCUTS.${constant}` } : {}),
    keys: constant ? (keys.get(constant) ?? null) : (literal ?? keysExpr),
    modifier: /\bmodifier\s*:\s*true\b/.test(block),
    shift: /\bshift\s*:\s*true\b/.test(block),
  };
}

function extract() {
  const entities = {};
  const relationships = {};
  const text = stripComments(read(COMMANDS));
  const keys = shortcutKeys();
  const handled = handledIds();
  const hasHandlers = files.has(HANDLERS);

  const moduleOf = (category) => {
    const id = `category:${category}`;
    entities[id] ??= { kind: 'module', label: category, data: { icon: 'module' } };
    return id;
  };
  for (const category of categoryOrder(text)) moduleOf(category);

  const decl = text.search(/export\s+const\s+COMMAND_DEFINITIONS\b/);
  const list = decl < 0 ? null : literalAfter(text, text.indexOf('=', decl), '[', ']');
  for (const object of list ? topLevelObjects(list.body) : []) {
    const id = stringValue(object.text, 'id');
    if (!id) continue;
    const category = stringValue(object.text, 'category') ?? 'uncategorized';
    const hidden = /\bhideWhenUnavailable\s*:\s*true\b/.test(object.text);
    const traits = [
      ...(hidden ? ['hidden when off'] : []),
      ...(hasHandlers && !handled.has(id) ? ['no handler'] : []),
    ];
    const entityId = `command:${id}`;
    entities[entityId] = {
      kind: 'command',
      label: id,
      data: {
        icon: 'terminal',
        labelKey: stringValue(object.text, 'labelKey') ?? null,
        category,
        ...shortcutOf(object.text, keys),
        ...(traits.length ? { traits } : {}),
      },
      evidence: [
        { kind: 'file', source: COMMANDS, location: { line: lineOf(text, list.at + object.at) } },
      ],
    };
    const module = moduleOf(category);
    relationships[`contains:${module}->${entityId}`] = {
      kind: 'contains',
      from: module,
      to: entityId,
    };
  }
  return { entities, relationships };
}

const present = [COMMANDS, HANDLERS, CONSTANTS].some((path) => request.subjectMatches(path));
result(present ? extract() : { entities: {}, relationships: {} });
