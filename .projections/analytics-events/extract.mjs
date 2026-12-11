import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const SRC = 'src';

// A `src/**/*.ts` pathspec skips the files directly in src/, so filter the full list instead.
const isSource = (path) =>
  path.startsWith(`${SRC}/`) &&
  /\.tsx?$/.test(path) &&
  !/\.(test|spec|d)\.tsx?$/.test(path) &&
  !path.startsWith(`${SRC}/test/`) &&
  !path.split('/').some((segment) => segment.startsWith('__'));
const read = (path) => readFileSync(join(request.root, path), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Blanked rather than removed, so lines still count. Line comments only after whitespace or at line start, so `'//'` in a string survives.
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '));

function areaOf(path) {
  const [, top, slice] = path.split('/');
  if (top === 'features') return `features/${slice}`;
  return path.split('/').length === 2 ? SRC : top;
}

function firstArgument(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open + 1; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
    } else if (char === "'" || char === '"' || char === '`') quote = char;
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char)) {
      if (depth === 0) return text.slice(open + 1, i);
      depth -= 1;
    } else if (char === ',' && depth === 0) return text.slice(open + 1, i);
  }
  return '';
}

const LITERAL = String.raw`'([^'\\\n]*)'|"([^"\\\n]*)"|` + '`([^`$\\\\]*)`';

function namesIn(argument) {
  const trimmed = argument.trim();
  const whole = trimmed.match(new RegExp(`^(?:${LITERAL})$`));
  if (whole) return [whole[1] ?? whole[2] ?? whole[3]];
  if (!trimmed.includes('?')) return [];
  return [...trimmed.matchAll(new RegExp(`[?:]\\s*(?:${LITERAL})(?=\\s*(?::|$))`, 'g'))].map(
    (m) => m[1] ?? m[2] ?? m[3]
  );
}

// A bare `capture(` counts only where PostHog's helper is imported: other files declare their own `capture`.
const importsCapture = (text) =>
  /import\s*\{(?:[^}]*[\s,])?capture\s*(?:,[^}]*)?\}\s*from\s*['"][^'"]*(?:posthog|\/init)['"]/.test(
    text
  );

function callSites(path) {
  const text = stripComments(read(path));
  const sites = [];
  const calls = importsCapture(text)
    ? /(?<![\w$.])(?:trackEvent|capture)\s*\(|\.capture\s*\(/g
    : /(?<![\w$.])trackEvent\s*\(|\.capture\s*\(/g;
  for (const m of text.matchAll(calls)) {
    const open = m.index + m[0].length - 1;
    const before = text.slice(Math.max(0, m.index - 9), m.index);
    if (/function\s*$/.test(before)) continue;
    for (const name of namesIn(firstArgument(text, open))) {
      if (name) sites.push({ name, line: lineOf(text, m.index) });
    }
  }
  return sites;
}

const isSnakeCase = (name) => /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(name);

function extract() {
  const entities = {};
  const relationships = {};
  const paths = request.files().filter(isSource).sort();
  for (const path of paths) {
    const sites = callSites(path);
    if (sites.length === 0) continue;
    const area = areaOf(path);
    const areaId = `area:${area}`;
    entities[areaId] ??= {
      kind: 'area',
      label: area,
      data: { icon: area.startsWith('features/') ? 'package' : 'module' },
    };
    for (const { name, line } of sites) {
      const eventId = `event:${name}`;
      const evidence = { kind: 'file', source: path, location: { line } };
      entities[eventId] ??= {
        kind: 'event',
        label: name,
        data: { icon: 'pulse', ...(isSnakeCase(name) ? {} : { traits: ['not snake_case'] }) },
        evidence: [],
      };
      entities[eventId].evidence.push(evidence);
      const relationshipId = `sends:${areaId}->${eventId}`;
      relationships[relationshipId] ??= {
        kind: 'sends',
        from: areaId,
        to: eventId,
        evidence: [],
      };
      relationships[relationshipId].evidence.push(evidence);
    }
  }
  return { entities, relationships };
}

result(request.subjectMatches(`${SRC}/**`) ? extract() : { entities: {}, relationships: {} });
