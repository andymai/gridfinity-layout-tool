import { describe, expect, it, vi } from 'vitest';
import { ASK_AI_CHECK } from '@/shared/askAi/askAiEntry';
import { ASK_AI_COMMANDS, commandsFor, menuCommands, parseCommand, planArgs } from './commands';

const host = () => ({
  newChat: vi.fn(),
  showHelp: vi.fn(),
  showHistory: vi.fn(() => true),
  compact: vi.fn(() => true),
  ask: vi.fn(),
  check: vi.fn(),
});
const named = (name: string) => {
  const command = ASK_AI_COMMANDS.find((entry) => entry.name === name);
  if (!command) throw new Error(name);
  return command;
};

describe('/check', () => {
  it('runs in every tool and hands the typed question to the host', () => {
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      expect(menuCommands('/ch', mode).map((command) => command.name)).toEqual(['check']);
    }
    const commands = host();
    expect(named('check').run('', '/check', commands)).toBeNull();
    expect(commands.check).toHaveBeenCalledWith('/check');
  });

  it('is the command that a link on a failed check puts in the question field', () => {
    const typed = parseCommand(ASK_AI_CHECK);
    expect(typed).toEqual({ name: 'check', args: '' });
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      expect(commandsFor(mode).map((command) => command.name)).toContain(typed?.name);
    }
  });
});

describe('/plan grid sizes', () => {
  it('takes a grid only from 0.5 to 50 units in half steps, and says so', () => {
    const run = (args: string) => {
      const ask = vi.fn();
      const command = ASK_AI_COMMANDS.find((entry) => entry.name === 'plan');
      const failed = command?.run(args, `/plan ${args}`, { ...host(), ask });
      return { failed, ask };
    };
    expect(run('6.2x4').failed).toBe('askAi.command.planGridSize');
    expect(run('51x4u').failed).toBe('askAi.command.planGridSize');
    expect(run('0.1x4u').failed).toBe('askAi.command.planGridSize');
    expect(run('6.5x4').failed).toBeNull();
    expect(run('450x380').failed).toBeNull();
  });
});

describe('the command registry', () => {
  it('offers only the commands of the tool on screen, filtered by what follows the slash', () => {
    expect(commandsFor('layout').map((command) => command.name)).toEqual([
      'new',
      'compact',
      'history',
      'help',
      'plan',
      'check',
    ]);
    expect(commandsFor('designer').map((command) => command.name)).toEqual([
      'new',
      'compact',
      'history',
      'help',
      'check',
      'arrange',
      'smooth',
    ]);
    expect(commandsFor('layout').map((command) => command.name)).not.toContain('arrange');
    expect(commandsFor('layout').map((command) => command.name)).not.toContain('smooth');
    expect(menuCommands('/', 'layout')).toHaveLength(6);
    expect(menuCommands('/c', 'layout').map((command) => command.name)).toEqual([
      'compact',
      'check',
    ]);
    expect(menuCommands('/p', 'layout').map((command) => command.name)).toEqual(['plan']);
    expect(menuCommands('/P', 'layout').map((command) => command.name)).toEqual(['plan']);
    expect(menuCommands('/plan 6x4', 'layout')).toEqual([]);
    expect(menuCommands('a /', 'layout')).toEqual([]);
  });

  it('reads the command and its arguments from a question', () => {
    expect(parseCommand('/Plan 450x380 spices')).toEqual({ name: 'plan', args: '450x380 spices' });
    expect(parseCommand('  /new')).toEqual({ name: 'new', args: '' });
    expect(parseCommand('no command')).toBeNull();
  });

  it('runs chat commands in the app', () => {
    const on = host();
    expect(named('new').run('', '/new', on)).toBeNull();
    expect(on.newChat).toHaveBeenCalledOnce();
    named('help').run('', '/help', on);
    expect(on.showHelp).toHaveBeenCalledOnce();
    expect(on.ask).not.toHaveBeenCalled();
  });

  it('opens the saved chats with /history, and says when there are none', () => {
    const on = host();
    expect(named('history').run('', '/history', on)).toBeNull();
    expect(on.showHistory).toHaveBeenCalledOnce();
    on.showHistory.mockReturnValue(false);
    expect(named('history').run('', '/history', on)).toBe('askAi.command.historyNothing');
    expect(on.ask).not.toHaveBeenCalled();
  });

  it('sends /plan with its drawer, and says what it needs without a size', () => {
    const on = host();
    expect(
      named('plan').run('450 × 380 spices and tea', '/plan 450 × 380 spices and tea', on)
    ).toBeNull();
    expect(on.ask).toHaveBeenCalledWith('/plan 450 × 380 spices and tea', {
      name: 'plan',
      width: 450,
      depth: 380,
      unit: 'mm',
      holds: 'spices and tea',
    });
    expect(named('plan').run('spices', '/plan spices', on)).toBe('askAi.command.planNeedsSize');
  });

  it('reads grid units for small sizes and a typed unit as given', () => {
    expect(planArgs('6x4')).toEqual({ name: 'plan', width: 6, depth: 4, unit: 'u' });
    expect(planArgs('17,5x15in tools')).toEqual({
      name: 'plan',
      width: 17.5,
      depth: 15,
      unit: 'in',
      holds: 'tools',
    });
    expect(planArgs('45x38cm')).toMatchObject({ unit: 'cm' });
    expect(planArgs('0x4')).toBeNull();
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

describe('/arrange and /smooth', () => {
  it.each(['arrange', 'smooth'])('asks with the typed question and the %s command', (name) => {
    const asked: unknown[] = [];
    const host = {
      newChat: () => undefined,
      showHelp: () => undefined,
      showHistory: () => false,
      compact: () => false,
      ask: (question: string, command?: unknown) => asked.push([question, command]),
      check: () => undefined,
    };
    const command = ASK_AI_COMMANDS.find((entry) => entry.name === name);
    expect(command?.run('', `/${name}`, host)).toBeNull();
    expect(asked).toEqual([[`/${name}`, { name }]]);
  });
});
