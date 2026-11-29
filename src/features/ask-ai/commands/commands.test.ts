import { describe, expect, it, vi } from 'vitest';
import { ASK_AI_COMMANDS, commandsFor, menuCommands, parseCommand } from './commands';

const host = () => ({ newChat: vi.fn(), showHelp: vi.fn() });
const named = (name: string) => {
  const command = ASK_AI_COMMANDS.find((entry) => entry.name === name);
  if (!command) throw new Error(name);
  return command;
};

describe('the command registry', () => {
  it('offers the commands of the tool on screen, filtered by what follows the slash', () => {
    expect(commandsFor('layout').map((command) => command.name)).toEqual(['new', 'help']);
    expect(commandsFor('designer').map((command) => command.name)).toEqual(['new', 'help']);
    expect(menuCommands('/', 'baseplate')).toHaveLength(2);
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
});
