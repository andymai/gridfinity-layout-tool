import { askCommand } from '@/agent/contract/commands';
import type { AskCommand, PlanCommand } from '@/agent/contract/commands';
import type { AskAiMode } from '../utils/askAiMode';

/** What a command may do in the panel. */
export interface CommandHost {
  readonly newChat: () => void;
  readonly showHelp: () => void;
  /** Opens the list of saved chats; false when the history holds none. */
  readonly showHistory: () => boolean;
  /** Condenses the earlier messages, with what to keep in focus; false when there is nothing to condense. */
  readonly compact: (focus: string) => boolean;
  readonly ask: (question: string, command?: AskCommand) => void;
  /** Runs the tool's own checks, then asks the typed question with their findings. */
  readonly check: (question: string) => void;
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

const SIZE = /^(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in|u)?(?:\s+|$)([\s\S]*)$/i;
// Without a unit, a size that a grid could have is in grid units, and a larger one in mm.
const LARGEST_GRID = 30;

/** The drawer of /plan, from what the reader typed after it, or null when it names no size. */
export function planArgs(args: string): PlanCommand | null {
  const match = SIZE.exec(args.trim());
  if (!match) return null;
  const width = Number(match[1].replace(',', '.'));
  const depth = Number(match[2].replace(',', '.'));
  if (!(width > 0 && depth > 0)) return null;
  const typed = match.at(3)?.toLowerCase() as PlanCommand['unit'] | undefined;
  const unit = typed ?? (width <= LARGEST_GRID && depth <= LARGEST_GRID ? 'u' : 'mm');
  const holds = match[4].trim().slice(0, 200);
  return { name: 'plan', width, depth, unit, ...(holds === '' ? {} : { holds }) };
}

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
    name: 'history',
    modes: EVERY_TOOL,
    kind: 'chat',
    descriptionKey: 'askAi.command.history',
    run: (_args, _typed, host) => (host.showHistory() ? null : 'askAi.command.historyNothing'),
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
  {
    name: 'plan',
    modes: ['layout'],
    kind: 'task',
    argsKey: 'askAi.command.planArgs',
    descriptionKey: 'askAi.command.plan',
    run: (args, typed, host) => {
      const command = planArgs(args);
      if (command === null) return 'askAi.command.planNeedsSize';
      if (!askCommand.safeParse(command).success) return 'askAi.command.planGridSize';
      host.ask(typed, command);
      return null;
    },
  },
  {
    name: 'check',
    modes: EVERY_TOOL,
    kind: 'task',
    descriptionKey: 'askAi.command.check',
    run: (_args, typed, host) => {
      host.check(typed);
      return null;
    },
  },
  {
    name: 'arrange',
    modes: ['designer'],
    kind: 'task',
    descriptionKey: 'askAi.command.arrange',
    run: (_args, typed, host) => {
      host.ask(typed, { name: 'arrange' });
      return null;
    },
  },
  {
    name: 'smooth',
    modes: ['designer'],
    kind: 'task',
    descriptionKey: 'askAi.command.smooth',
    run: (_args, typed, host) => {
      host.ask(typed, { name: 'smooth' });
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
