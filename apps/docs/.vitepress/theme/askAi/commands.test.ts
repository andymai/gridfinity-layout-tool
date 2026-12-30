import { describe, expect, it } from 'vitest';
import { DOCS_COMMANDS, menuCommands, nextOption, questionError, typedCommand } from './commands';

const names = (text: string): string[] => menuCommands(text).map((command) => command.name);

describe('the command menu of the docs panel', () => {
  it('offers each command after a slash alone', () => {
    expect(names('/')).toEqual(['new', 'compact', 'help']);
  });

  it('narrows as the reader types the name, in any case', () => {
    expect(names('/c')).toEqual(['compact']);
    expect(names('/HE')).toEqual(['help']);
    expect(names('/x')).toEqual([]);
    expect(names('/e')).toEqual([]);
  });

  it.each(['', 'new', ' /new', '/compact ', '/compact the drawer', 'how do I use /new?'])(
    'stays closed for %j',
    (text) => {
      expect(menuCommands(text)).toEqual([]);
    }
  );
});

describe('a typed command', () => {
  it('is null for a plain question, and for a slash alone', () => {
    expect(typedCommand('How tall can a bin be?')).toBeNull();
    expect(typedCommand('What does /new do?')).toBeNull();
    expect(typedCommand('/')).toBeNull();
  });

  it('gives the command, in any case and with space around it', () => {
    expect(typedCommand('  /NEW  ')).toEqual({ command: DOCS_COMMANDS[0], args: '' });
    expect(typedCommand('/help')).toMatchObject({ command: { name: 'help' } });
  });

  it('gives the text after the name, with its line breaks', () => {
    expect(typedCommand('/compact  the pen bin\nand the lid ')).toEqual({
      command: DOCS_COMMANDS[1],
      args: 'the pen bin\nand the lid',
    });
  });

  it('gives the name of a command that the panel does not have, as the reader typed it', () => {
    expect(typedCommand('/Check my layout')).toEqual({ unknown: 'Check' });
    expect(typedCommand('/docs/settings is wrong')).toEqual({ unknown: 'docs/settings' });
    expect(typedCommand('/newer')).toEqual({ unknown: 'newer' });
  });

  it('cuts a long name that is not a command', () => {
    expect(typedCommand(`/${'x'.repeat(900)}`)).toEqual({ unknown: 'x'.repeat(24) });
  });
});

describe('the length of a question', () => {
  it('can be 4,000 characters, without the space around them', () => {
    expect(questionError(` ${'x'.repeat(4000)}\n`)).toBeNull();
    expect(questionError('x'.repeat(4001))).toBe(
      'A question can have up to 4000 characters. Make it shorter.'
    );
  });
});

describe('the arrow keys in the menu', () => {
  it('move by one, and go around at each end', () => {
    expect(nextOption(0, 1, 3)).toBe(1);
    expect(nextOption(2, 1, 3)).toBe(0);
    expect(nextOption(0, -1, 3)).toBe(2);
    expect(nextOption(1, -1, 3)).toBe(0);
  });

  it('stay at zero in an empty menu', () => {
    expect(nextOption(0, 1, 0)).toBe(0);
    expect(nextOption(0, -1, 0)).toBe(0);
  });
});
