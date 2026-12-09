export interface DocsCommand {
  /** Typed after the slash. */
  readonly name: 'new' | 'compact' | 'help';
  readonly args?: string;
  readonly description: string;
}

export const DOCS_COMMANDS: readonly DocsCommand[] = [
  { name: 'new', description: 'Start a new chat' },
  { name: 'compact', args: '[focus]', description: 'Condense the earlier messages' },
  { name: 'help', description: 'Show what Ask AI can do here' },
];

/** The commands that the menu offers while the reader types the first word after a slash. */
export function menuCommands(text: string): DocsCommand[] {
  const typed = /^\/(\S*)$/.exec(text);
  if (!typed) return [];
  const prefix = typed[1].toLowerCase();
  return DOCS_COMMANDS.filter((command) => command.name.startsWith(prefix));
}

// A long first word, such as a pasted path, still gives a short error line.
const MAX_NAME = 24;

export type TypedCommand =
  | { readonly command: DocsCommand; readonly args: string }
  | { readonly unknown: string };

/** The command in a question that starts with a slash, or null for a plain question. */
export function typedCommand(text: string): TypedCommand | null {
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim());
  if (!match) return null;
  const name = match[1].toLowerCase();
  const command = DOCS_COMMANDS.find((known) => known.name === name);
  return command ? { command, args: match[2] } : { unknown: match[1].slice(0, MAX_NAME) };
}

/** The place of the option that an arrow key moves to: past either end, it goes around. */
export const nextOption = (at: number, step: 1 | -1, count: number): number =>
  count === 0 ? 0 : (at + step + count) % count;
