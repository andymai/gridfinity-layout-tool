import { describe, expect, it, vi } from 'vitest';
import { ASK_AI_COMMANDS, commandsFor, menuCommands, parseCommand } from './commands';

const host = () => ({ newChat: vi.fn(), showHelp: vi.fn(), compact: vi.fn(() => true) });
const named = (name: string) => {
  const command = ASK_AI_COMMANDS.find((entry) => entry.name === name);
  if (!command) throw new Error(name);
  return command;
};

describe('the command registry', () => {
  it('offers the commands of the tool on screen, filtered by what follows the slash', () => {
    expect(commandsFor('layout').map((command) => command.name)).toEqual([
      'new',
      'compact',
      'help',
    ]);
    expect(commandsFor('designer').map((command) => command.name)).toEqual([
      'new',
      'compact',
      'help',
    ]);
    expect(menuCommands('/', 'baseplate')).toHaveLength(3);
    expect(menuCommands('/c', 'layout').map((command) => command.name)).toEqual(['compact']);
    expect(menuCommands('/h', 'layout').map((command) => command.name)).toEqual(['help']);
    expect(menuCommands('/H', 'layout').map((command) => command.name)).toEqual(['help']);
    expect(menuCommands('/help me', 'layout')).toEqual([]);
    expect(menuCommands('a /', 'layout')).toEqual([]);
  });

  it('reads the command and its arguments from a question', () => {
    expect(parseCommand('/Help now')).toEqual({ name: 'help', args: 'now' });
    expect(parseCommand('  /new')).toEqual({ name: 'new', args: '' });
    expect(parseCommand('no command')).toBeNull();
  });

  it('runs chat commands in the app', () => {
    const on = host();
    expect(named('new').run('', '/new', on)).toBeNull();
    expect(on.newChat).toHaveBeenCalledOnce();
    named('help').run('', '/help', on);
    expect(on.showHelp).toHaveBeenCalledOnce();
  });

  it('condenses the chat with an optional focus, and says when there is nothing to condense', () => {
    const on = host();
    const compact = named('compact');
    expect(compact.argsKey).toBe('askAi.command.compactArgs');
    expect(compact.run('  the drawer size ', '/compact the drawer size', on)).toBeNull();
    expect(on.compact).toHaveBeenCalledWith('the drawer size');
    on.compact.mockReturnValueOnce(false);
    expect(compact.run('', '/compact', on)).toBe('askAi.command.compactNothing');
  });
});
