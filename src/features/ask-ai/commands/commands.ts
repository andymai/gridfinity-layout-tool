import type { AskAiMode } from '../utils/askAiMode';

/** What a command may do in the panel. */
export interface CommandHost {
  readonly newChat: () => void;
  readonly showHelp: () => void;
  /** Condenses the earlier messages, with what to keep in focus; false when there is nothing to condense. */
  readonly compact: (focus: string) => boolean;
}

export interface AskAiCommand {
  /** Typed after the slash. It stays English in every locale, like a command line. */
  readonly name: string;
  readonly modes: readonly AskAiMode[];
  /** chat: runs in the app. task: sends a question with fixed guidance on the server. */
  readonly kind: 'chat' | 'task';
  /** The key of the arguments as the menu shows them, for a command that takes any. */
  readonly argsKey?: string;
  readonly descriptionKey: string;
  /** Runs the command, or returns the key of the error to show. */
  readonly run: (args: string, typed: string, host: CommandHost) => string | null;
}

const EVERY_TOOL: readonly AskAiMode[] = ['layout', 'designer', 'baseplate'];

export const ASK_AI_COMMANDS: readonly AskAiCommand[] = [
  {
    name: 'new',
    modes: EVERY_TOOL,
    kind: 'chat',
    descriptionKey: 'askAi.command.new',
    run: (_args, _typed, host) => {
      host.newChat();
      return null;
    },
  },
  {
    name: 'compact',
    modes: EVERY_TOOL,
    kind: 'chat',
    argsKey: 'askAi.command.compactArgs',
    descriptionKey: 'askAi.command.compact',
    run: (args, _typed, host) =>
      host.compact(args.trim()) ? null : 'askAi.command.compactNothing',
  },
  {
    name: 'help',
    modes: EVERY_TOOL,
    kind: 'chat',
    descriptionKey: 'askAi.command.help',
    run: (_args, _typed, host) => {
      host.showHelp();
      return null;
    },
  },
];

export const commandsFor = (mode: AskAiMode): AskAiCommand[] =>
  ASK_AI_COMMANDS.filter((command) => command.modes.includes(mode));

/** The commands that the menu offers while the reader types the first word after a slash. */
export function menuCommands(text: string, mode: AskAiMode): AskAiCommand[] {
  const typed = /^\/(\S*)$/.exec(text);
  if (!typed) return [];
  const prefix = typed[1].toLowerCase();
  return commandsFor(mode).filter((command) => command.name.startsWith(prefix));
}

/** The command and its arguments in a question that starts with a slash, or null. */
export function parseCommand(
  text: string
): { readonly name: string; readonly args: string } | null {
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim());
  return match ? { name: match[1].toLowerCase(), args: match[2] } : null;
}
