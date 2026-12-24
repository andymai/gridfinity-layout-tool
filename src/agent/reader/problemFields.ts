import type { ZodError } from 'zod';

/** The fields that a refused input has a problem at, as a sentence for the refusal. */
export function problemFields(error: ZodError): string {
  const fields = error.issues
    .flatMap((issue) =>
      issue.code === 'unrecognized_keys'
        ? issue.keys.map((key) => [...issue.path, key].join('.'))
        : [issue.path.join('.')]
    )
    .slice(0, 4)
    .map((field) => JSON.stringify(field.slice(0, 40)));
  return fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
}
