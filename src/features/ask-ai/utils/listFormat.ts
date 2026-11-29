/**
 * A short list in the reader's language, such as "Paprika, Cumin, Thyme".
 * Chinese unit lists have no separator at all, so Chinese takes its
 * conjunction list ("A、B和C") instead.
 */
export function unitList(locale: string): Intl.ListFormat {
  return new Intl.ListFormat(locale, { type: locale.startsWith('zh') ? 'conjunction' : 'unit' });
}

/**
 * The text with its first letter in capitals, as a sentence starts. Georgian
 * prose has no capitals: its upper case is the Mtavruli script.
 */
export function startOfSentence(text: string, locale: string): string {
  if (locale.startsWith('ka')) return text;
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}
