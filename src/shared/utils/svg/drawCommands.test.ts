import { describe, expect, it } from 'vitest';
import { SVGPathData } from 'svg-pathdata';
import { drawCommands } from './drawCommands';

// The library leaves `relative` out of the line that it makes from a Z.
const plain = (commands: readonly object[]) =>
  commands.map((command) => ({ ...command, relative: undefined }));

describe('drawCommands', () => {
  it.each([
    ['H and V', 'M 1 2 H 5 V 8', 'M 1 2 L 5 2 L 5 8'],
    ['Z', 'M 1 2 L 5 2 L 5 8 Z', 'M 1 2 L 5 2 L 5 8 L 1 2'],
    ['S after C', 'M 0 0 C 0 4 4 4 4 0 S 8 -4 8 0', 'M 0 0 C 0 4 4 4 4 0 C 4 -4 8 -4 8 0'],
    ['S after a line', 'M 0 0 L 4 0 S 8 -4 8 0', 'M 0 0 L 4 0 C 4 0 8 -4 8 0'],
    ['T after Q', 'M 0 0 Q 2 4 4 0 T 8 0', 'M 0 0 Q 2 4 4 0 Q 6 -4 8 0'],
    ['T after T', 'M 0 0 Q 2 4 4 0 T 8 0 T 12 0', 'M 0 0 Q 2 4 4 0 Q 6 -4 8 0 Q 10 4 12 0'],
    [
      'relative commands',
      'm 1 1 h 4 c 0 4 4 4 4 0 s 4 -4 4 0',
      'M 1 1 L 5 1 C 5 5 9 5 9 1 C 9 -3 13 -3 13 1',
    ],
  ])('spells out %s', (_name, short, spelledOut) => {
    expect(plain(drawCommands(short))).toEqual(plain(new SVGPathData(spelledOut).commands));
  });

  it('throws on bad path data', () => {
    expect(() => drawCommands('M 0 0 L nope')).toThrow();
  });
});
