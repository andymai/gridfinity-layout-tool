import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { designScreen, formatDesignScreen, lockLabel } from './designScreen';
import type { DesignScreen } from './designScreen';
import { DESIGN_SCREEN_LIMITS } from './designScreenLimits';
import { LOCKED_CONTROLS } from './lockedControls';

type Schema = { $ref?: string; properties?: Record<string, Schema>; anyOf?: Schema[] };

const schema = JSON.parse(
  readFileSync(join(process.cwd(), 'public/schema/bin-design.schema.json'), 'utf8')
) as { $defs: Record<string, Schema> };

function propertiesOf(node: Schema): Record<string, Schema> {
  const resolved = node.$ref ? (schema.$defs[node.$ref.split('/').at(-1) ?? ''] ?? {}) : node;
  return Object.assign({}, ...(resolved.anyOf ?? []).map(propertiesOf), resolved.properties);
}

const isSetting = (path: string): boolean => {
  let node: Schema | undefined = { $ref: '#/$defs/BinParams' };
  for (const key of path.split('.')) node = node && propertiesOf(node)[key];
  return node !== undefined;
};

const built: DesignScreen = { build: 'built', failure: null, warnings: [], moreWarnings: 0 };

describe('the locked list of the design screen', () => {
  it('names each lock by settings of the bin design file', () => {
    for (const control of LOCKED_CONTROLS) {
      const label = lockLabel(control);
      // A label names its setting in parentheses, first: "(base.style)", "(style solid)",
      // and each other dotted path in it is a setting too.
      const first = label === control ? control : /\(([\w.]+)/.exec(label)?.[1];
      const paths = new Set([first, ...(label.match(/\b\w+(?:\.\w+)+\b/g) ?? [])]);
      for (const path of paths) expect(path && isSetting(path), `${control}: ${path}`).toBe(true);
    }
  });

  it('words each lock with its label and the reason that the panel gives', () => {
    const lines = formatDesignScreen({
      ...built,
      locked: [
        { control: 'base.screw', reason: 'Not on a Nesting base.' },
        { control: 'lid.enabled', reason: 'Turn on the stacking lip.' },
      ],
    });
    expect(lines.slice(-3)).toEqual([
      expect.stringContaining('The panel locks these settings now'),
      '  - screw holes (base.style): "Not on a Nesting base."',
      '  - lid.enabled: "Turn on the stacking lip."',
    ]);
  });

  it('says when nothing is locked, and adds no line to a read without the list', () => {
    expect(formatDesignScreen({ ...built, locked: [] }).at(-1)).toBe(
      '- The panel locks no setting.'
    );
    expect(formatDesignScreen(built)).toEqual([
      'What the bin designer shows now:',
      '- The preview shows the current settings.',
      '- The build gives no warnings.',
    ]);
  });

  it('refuses a control that the panel does not have, and text past its bound', () => {
    const read = (lock: object) => designScreen.safeParse({ ...built, locked: [lock] }).success;
    expect(read({ control: 'base.stackingLip', reason: 'Off.' })).toBe(true);
    expect(read({ control: 'base.magnets', reason: 'Off.' })).toBe(false);
    expect(
      read({ control: 'base.stackingLip', reason: 'x'.repeat(DESIGN_SCREEN_LIMITS.REASON + 1) })
    ).toBe(false);
    expect(designScreen.safeParse({ ...built, variantOf: 'p'.repeat(65) }).success).toBe(false);
  });
});
