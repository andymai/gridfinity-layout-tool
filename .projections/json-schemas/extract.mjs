import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, result } from '@githubnext/projections-sdk/extractor';

const DIR = 'public/schema';
const SUFFIX = '.schema.json';

const schemaFiles = [...request.files()]
  .filter((path) => path.startsWith(`${DIR}/`) && path.endsWith(SUFFIX) && !path.slice(DIR.length + 1).includes('/'))
  .sort();

const nameOf = (path) => path.slice(DIR.length + 1, -SUFFIX.length);
const defId = (schema, def) => (def === null ? `definition:${schema}#` : `definition:${schema}#/$defs/${def}`);
const sortedKeys = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).sort() : [];
const sortedStrings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string').sort() : []);

function collectRefs(node, out) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') out.add(value);
    else collectRefs(value, out);
  }
}

function extract() {
  const entities = {};
  const relationships = {};
  const schemas = [];
  // A cross-file $ref names its target by $id (a full URL) or by file name.
  const byLocation = new Map();

  for (const path of schemaFiles) {
    // Fail loudly: skipping a broken file would show its definitions as deleted.
    let doc;
    try {
      doc = JSON.parse(readFileSync(join(request.root, path), 'utf8'));
    } catch (error) {
      throw new Error(`json-schemas: cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      throw new Error(`json-schemas: ${path} is not a JSON object`);
    }
    const schema = nameOf(path);
    const fileName = path.slice(DIR.length + 1);
    const defs = doc.$defs && typeof doc.$defs === 'object' && !Array.isArray(doc.$defs) ? doc.$defs : {};
    schemas.push({ schema, path, doc, defs });
    byLocation.set(fileName, schema);
    if (typeof doc.$id === 'string') byLocation.set(doc.$id.split('#')[0], schema);

    const module = `module:${schema}`;
    entities[module] = {
      kind: 'module',
      label: fileName,
      data: {
        icon: 'file',
        ...(typeof doc.$id === 'string' ? { id: doc.$id } : {}),
        ...(typeof doc.title === 'string' ? { title: doc.title } : {}),
      },
      evidence: [{ kind: 'file', source: path }],
    };

    const add = (def, node) => {
      const id = defId(schema, def);
      entities[id] = {
        kind: def === null ? 'root' : 'definition',
        label: def === null ? `${schema} (root)` : def,
        data: {
          icon: def === null ? 'file-code' : 'code',
          properties: sortedKeys(node?.properties),
          required: sortedStrings(node?.required),
        },
        evidence: [{ kind: 'file', source: path }],
      };
      relationships[`contains:${module}->${id}`] = { kind: 'contains', from: module, to: id };
    };
    add(null, doc);
    for (const def of Object.keys(defs).sort()) add(def, defs[def]);
  }

  const resolve = (fromSchema, ref) => {
    const hash = ref.indexOf('#');
    const location = hash === -1 ? ref : ref.slice(0, hash);
    const pointer = hash === -1 ? '' : ref.slice(hash + 1);
    let target = fromSchema;
    if (location !== '') {
      target = byLocation.get(location) ?? byLocation.get(location.split('/').pop() ?? '');
      if (target === undefined) return null;
    }
    const match = pointer.match(/^\/\$defs\/([^/]+)/);
    const def = match ? match[1].replace(/~1/g, '/').replace(/~0/g, '~') : null;
    if (!match && pointer !== '' && pointer !== '/') return null;
    const id = defId(target, def);
    return entities[id] ? id : null;
  };

  for (const { schema, doc, defs } of schemas) {
    const holders = [[null, Object.fromEntries(Object.entries(doc).filter(([key]) => key !== '$defs'))]];
    for (const def of Object.keys(defs).sort()) holders.push([def, defs[def]]);
    for (const [def, node] of holders) {
      const refs = new Set();
      collectRefs(node, refs);
      const from = defId(schema, def);
      for (const ref of [...refs].sort()) {
        const to = resolve(schema, ref);
        if (to) relationships[`refs:${from}->${to}`] = { kind: 'refs', from, to };
      }
    }
  }

  return { entities, relationships };
}

result(request.subjectMatches(`${DIR}/*${SUFFIX}`) ? extract() : { entities: {}, relationships: {} });
