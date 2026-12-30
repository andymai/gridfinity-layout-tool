import designSchema from '../../../../public/schema/bin-design.schema.json';
import { isRecord } from '@/shared/utils/isRecord';

type Json = Readonly<Record<string, unknown>>;

const DEFS: Readonly<Record<string, Json | undefined>> = designSchema.$defs;
const INDEX = /^\d+$/;
const COLOR_PATTERN = '^#[0-9a-fA-F]{6}$';
// The app also reads a short color, such as #222.
const COLOR = /^#([\da-f]{3}|[\da-f]{6})$/i;

/** The schemas that one value can follow, with each reference and each choice opened. */
function choicesOf(schema: Json | undefined): readonly Json[] {
  if (schema === undefined) return [];
  if (typeof schema.$ref === 'string') return choicesOf(DEFS[schema.$ref.split('/').at(-1) ?? '']);
  const either = schema.oneOf ?? schema.anyOf;
  return Array.isArray(either) ? (either as readonly Json[]).flatMap(choicesOf) : [schema];
}

const namedKeys = (schema: Json): Json => (isRecord(schema.properties) ? schema.properties : {});

/** The schemas of an object's key or a list's item. Empty for one that the schema does not name. */
function inside(schemas: readonly Json[], key: string): readonly Json[] {
  return schemas.flatMap((schema) => {
    const named = namedKeys(schema);
    const rest = INDEX.test(key) && schema.type === 'array' ? 'items' : 'additionalProperties';
    const next = Object.hasOwn(named, key) ? named[key] : schema[rest];
    return isRecord(next) ? choicesOf(next) : [];
  });
}

const schemasAt = (path: string): readonly Json[] =>
  (path === '' ? [] : path.split('.')).reduce(
    (schemas, key) => inside(schemas, key),
    choicesOf(DEFS.BinParams)
  );

/** The keys of the object setting at a path, or of the whole design at ''. Empty for a list, a map or a plain value. */
export const settingKeys = (path: string): readonly string[] =>
  schemasAt(path).flatMap((schema) => Object.keys(namedKeys(schema)));

/** The only values that a schema takes, or null when it takes any value of its type. */
function wordsOf(schema: Json): readonly unknown[] | null {
  if (Array.isArray(schema.enum)) return schema.enum as readonly unknown[];
  return 'const' in schema ? [schema.const] : null;
}

const typesOf = (schema: Json): readonly unknown[] => [schema.type].flat();

function hasKind(value: unknown, schema: Json): boolean {
  const words = wordsOf(schema);
  if (words !== null) return words.includes(value);
  return typesOf(schema).some((type) => {
    if (type === 'array') return Array.isArray(value);
    if (type === 'object') return isRecord(value);
    if (type === 'null') return value === null;
    if (type === 'integer') return typeof value === 'number';
    if (schema.pattern === COLOR_PATTERN) return typeof value === 'string' && COLOR.test(value);
    return typeof value === type;
  });
}

const TYPE_TEXT: Readonly<Record<string, string>> = {
  number: 'a number',
  integer: 'a whole number',
  string: 'a text',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object of settings',
};

function takenText(schemas: readonly Json[]): string {
  const types = schemas
    .filter((schema) => wordsOf(schema) === null)
    .flatMap((schema) =>
      schema.pattern === COLOR_PATTERN
        ? ['a color such as #336699']
        : typesOf(schema).flatMap((type) => TYPE_TEXT[String(type)] ?? [])
    );
  const words = schemas
    .flatMap((schema) => wordsOf(schema) ?? [])
    .filter((word) => word !== null)
    .map(String);
  const list = words.length === 1 ? JSON.stringify(words[0]) : `one of ${words.join(', ')}`;
  return [...new Set(types), ...(words.length === 0 ? [] : [list])].join(' or ');
}

function misfit(at: string, value: unknown, schemas: readonly Json[]): string | null {
  if (schemas.length === 0 || value === undefined) return null;
  const fitting = schemas.filter((schema) => hasKind(value, schema));
  if (fitting.length === 0) return `${at} takes ${takenText(schemas)}.`;
  if (typeof value !== 'object' || value === null) return null;
  for (const [key, item] of Object.entries(value)) {
    const found = misfit(`${at}.${key}`, item, inside(fitting, key));
    if (found !== null) return found;
  }
  return null;
}

/**
 * Why the bin design schema does not take the kind of `value` at `path`, with
 * the kinds or the words that it takes, or null. The limits of a number, and a
 * key that the schema does not name, are for other checks. Null at the path
 * itself removes the setting, so it fits.
 */
export const kindProblem = (path: string, value: unknown): string | null =>
  value === null ? null : misfit(path, value, schemasAt(path));
