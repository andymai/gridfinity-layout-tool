/** A tool as the model receives it: its description and its input JSON schema. */
export interface ToolWithSchema {
  readonly description?: string;
  readonly input_schema: unknown;
}

// A name inside a regex or an enum is a value the model may send, not text that describes it.
const SKIPPED_KEYS = new Set(['pattern', 'enum']);

function descriptions(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) descriptions(item, out);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    if (SKIPPED_KEYS.has(key)) continue;
    if (key === 'description' && typeof value === 'string') out.push(value);
    else descriptions(value, out);
  }
}

/** The text that the model reads for one tool: its description and each description in its input schema. */
export function toolText(tool: ToolWithSchema): string {
  const out: string[] = tool.description === undefined ? [] : [tool.description];
  descriptions(tool.input_schema, out);
  return out.join('\n');
}

/**
 * The dotted path of each property in a JSON schema whose schema names no
 * type, enum, anyOf or properties, so the schema leaves its value open.
 */
export function untypedProperties(schema: unknown, at = ''): string[] {
  if (Array.isArray(schema)) return schema.flatMap((item) => untypedProperties(item, at));
  if (typeof schema !== 'object' || schema === null) return [];
  const node = schema as Record<string, unknown>;
  const found: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      for (const [name, property] of Object.entries(value)) {
        const path = at === '' ? name : `${at}.${name}`;
        const open =
          typeof property === 'object' &&
          property !== null &&
          !['type', 'enum', 'anyOf', 'properties'].some((field) => field in property);
        if (open) found.push(path);
        found.push(...untypedProperties(property, path));
      }
    } else if (key === 'items' || key === 'anyOf' || key === 'oneOf' || key === 'allOf') {
      found.push(...untypedProperties(value, at));
    }
  }
  return found;
}
