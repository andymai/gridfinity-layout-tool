import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DESIGN_BINS_MAX,
  DESIGN_TEXT_PATHS,
  OWN_CALL_HEADS,
  PARTS_BIN_TEXT,
  POCKET_HEADS,
  POCKET_OPTIONS,
  RENAMES_MAX,
  newPathPocket,
  newPocket,
  optionalDesignSettings,
} from '../agent/index.js';
import { BASEPLATE_KEYS } from '../../../src/agent/changes/baseplateChanges';
import { REFUSED_DESIGN_PATHS } from '../../../src/agent/changes/designChanges';
import { APPEARANCE_SETTINGS, LABS_SETTINGS } from '../../../src/agent/contract/appearanceChanges';
import { DEFAULT_BIN_PARAMS } from '../../../src/features/bin-designer/constants/defaults';
import { SUPPORTED_LOCALES } from '../../../src/i18n/types';
import { BASEPLATE_PARAMS_KEYS } from '../../../src/shared/schema/layoutKeys';
import { toolText, untypedProperties } from '../../../src/test/toolText';
import type { ToolWithSchema } from '../../../src/test/toolText';
import { toolDefinitions } from './tools.js';

const corpus = { version: 'test', map: '', pages: {} };

function appTool(name: string): ToolWithSchema {
  const found = toolDefinitions(corpus, true, 'app').find(
    (tool) => 'name' in tool && tool.name === name
  );
  if (found === undefined || !('input_schema' in found)) throw new Error(`no ${name}`);
  return found;
}

const names = (text: string, word: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9_])${word}(?![A-Za-z0-9_])`).test(text);

const unnamed = (text: string, words: readonly string[]): string[] =>
  words.filter((word) => !names(text, word));

// Each of these leaves its value open on purpose; its refine and the preparer check it.
const OPEN_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  propose_cutout_changes: ['set.value'],
  propose_design_changes: ['set.value', 'pockets.value', 'raised.value', 'more.set.value'],
};

describe('the setting tool text that the model reads', () => {
  it('keeps one list of baseplate keys for the preparer and the layout schema', () => {
    expect([...BASEPLATE_KEYS]).toEqual([...BASEPLATE_PARAMS_KEYS]);
  });

  it('names each baseplate key, with the list built from the constant', () => {
    const baseplate = toolText(appTool('propose_baseplate_changes'));
    expect(unnamed(baseplate, BASEPLATE_KEYS)).toEqual([]);
    expect(baseplate).toContain(BASEPLATE_KEYS.join(', '));
  });

  it('names the grid shift keys, their sign, and the shaped drawer they need', () => {
    const baseplate = toolText(appTool('propose_baseplate_changes'));
    expect(unnamed(baseplate, ['gridShiftX', 'gridShiftY'])).toEqual([]);
    expect(baseplate).toContain('a positive gridShiftX moves it to the right');
    expect(baseplate).toContain('a positive gridShiftY to the back');
  });

  it('leaves the math of a centered grid to the app', () => {
    const baseplate = toolText(appTool('propose_baseplate_changes'));
    expect(baseplate).toContain('give center equalMargins');
    expect(baseplate).toContain('give center wholeCells only when');
    expect(baseplate).toContain('Only center wholeCells changes');
    expect(baseplate).toContain('need a drawer with a custom shape');
  });

  it('names lowProfileBase as a layout field that changes each bin, with the snap clip rule', () => {
    const baseplate = toolText(appTool('propose_baseplate_changes'));
    expect(unnamed(baseplate, ['lowProfileBase'])).toEqual([]);
    expect(baseplate).toContain('lowProfileBase is on the layout');
    expect(baseplate).toContain('changes each bin');
    expect(baseplate).toContain('snap clips');
    expect(baseplate).toContain('magnetHoles or solidFloor');
  });

  it('points the design set at read_my_design', () => {
    const schema = appTool('propose_design_changes').input_schema as {
      properties: { set: { items: { properties: Record<string, { description: string }> } } };
    };
    const { path, value } = schema.properties.set.items.properties;
    for (const text of [path.description, value.description]) {
      expect(names(text, 'read_my_design')).toBe(true);
      expect(names(text, 'read_my_baseplate')).toBe(false);
    }
  });

  it('names each design path that the tool refuses', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(REFUSED_DESIGN_PATHS).toEqual(expect.arrayContaining(['cutouts', 'cellMask']));
    expect(REFUSED_DESIGN_PATHS.filter((path) => !design.includes(path))).toEqual([]);
    expect(design).toContain(REFUSED_DESIGN_PATHS.join(', '));
  });

  it('lists the settings that a read of a new design leaves out, made from the schema', () => {
    const { description } = appTool('propose_design_changes');
    const optional = optionalDesignSettings();
    expect(description).toContain(`with the keys of an object in braces: ${optional}.`);
    expect(unnamed(optional, ['interiorFilletMm', 'floorRaises', 'dividerHeight'])).toEqual([]);
    const docsTools = JSON.stringify(toolDefinitions(corpus, true, 'docs'));
    expect(docsTools).not.toContain('interiorFilletMm');
  });

  it('says what a low front and a texture take, which a new design shows no example of', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(unnamed(design, ['lowFront', 'floorTexture', 'wallTexture', 'lid.texture'])).toEqual([]);
    expect(design).toContain(PARTS_BIN_TEXT);
  });

  it('names each text setting, which a design with no text leaves out of its read', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(unnamed(design, DESIGN_TEXT_PATHS)).toEqual([]);
    expect(design).toContain('one call can set the grid and its captions');
  });

  it('names the floor raise of a compartment for a fill to a height, with its form', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(names(design, 'compartments.floorRaises')).toBe(true);
    expect(design).toContain('To fill a compartment or raise its floor to a height');
    expect(design).toContain('such as [20, 0]');
  });

  it('sends exact compartment sizes to compartmentSizes', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(names(design, 'compartmentSizes')).toBe(true);
    expect(design).toContain('a divider that is not in the middle');
  });

  it('merges compartments itself, and says how lists beside the merges count', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(names(design, 'compartmentMerges')).toBe(true);
    expect(design).not.toContain('cannot merge');
    expect(design).toContain('drop the merges that the design has');
    expect(design).toContain('count the compartments after the merges');
  });

  it('makes more designs in one call, and links bins in a later propose_changes call', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(names(design, 'more')).toBe(true);
    expect(design).toContain(`up to ${DESIGN_BINS_MAX - 1} more designs`);
    expect(design).toContain('after Apply, link placed bins');
    expect(design).toContain('later propose_changes call');
  });

  it('takes mergeBins in the layout read of the app door, and not of the docs door', () => {
    const read = appTool('read_my_layout');
    expect(names(read.description ?? '', 'mergeBins')).toBe(true);
    expect(read.input_schema).toMatchObject({
      properties: { mergeBins: { type: 'array', minItems: 2, maxItems: 80 } },
    });
    expect(JSON.stringify(toolDefinitions(corpus, true, 'docs'))).not.toContain('mergeBins');
  });

  it('renames several items in one call, each in more with its own kind, id and name', () => {
    const rename = toolText(appTool('rename_item'));
    expect(names(rename, 'more')).toBe(true);
    expect(rename).toContain('rename them in one call');
    expect(rename).toContain(`up to ${RENAMES_MAX - 1} more items`);
    expect(rename).toContain('one Undo restores each old name');
  });

  it('opens one side of a bin with the largest U cutout, and sets each side so no other wall opens', () => {
    const design = toolText(appTool('propose_design_changes'));
    expect(design).toContain('No setting removes a wall.');
    expect(design).toContain('walls.shape u-shape');
    expect(design).toContain('width 100 and depth 100 (percent)');
    expect(design).toContain('widthMm and depthMm null on that side');
    for (const side of ['front', 'back', 'left', 'right']) {
      expect(design).toContain(`walls.${side}`);
    }
    // The reason that the text names each side: a new design holds cutouts on these two.
    expect(DEFAULT_BIN_PARAMS.walls.left.enabled).toBe(true);
    expect(DEFAULT_BIN_PARAMS.walls.right.enabled).toBe(true);
  });

  it('names each appearance setting', () => {
    expect(unnamed(toolText(appTool('propose_appearance_changes')), APPEARANCE_SETTINGS)).toEqual(
      []
    );
  });

  it("says in its description that it changes the reader's settings on this device, by key", () => {
    const { description } = appTool('propose_appearance_changes');
    expect(description).toContain("Change the reader's settings on this device.");
    expect(unnamed(description ?? '', APPEARANCE_SETTINGS)).toEqual([]);
  });

  it('names each Labs path, and keeps the 3D engine out because it needs a reload', () => {
    const { description = '' } = appTool('propose_appearance_changes');
    expect(LABS_SETTINGS.filter((path) => !description.includes(path))).toEqual([]);
    expect(description).not.toContain('brepkit_kernel');
    expect(description).toContain('The 3D engine switch is not one of them: it needs a reload');
  });

  it('names the language setting and each value that it takes', () => {
    const text = toolText(appTool('propose_appearance_changes'));
    const codes = SUPPORTED_LOCALES.map((info) => info.code);
    expect(text).toContain(`locale: ${['auto', ...codes].join(', ')}.`);
    expect(appTool('propose_appearance_changes').description).toContain('locale, the language');
  });
});

describe('the pocket tool text that the model reads', () => {
  const cutout = toolText(appTool('propose_cutout_changes'));
  const design = toolText(appTool('propose_design_changes'));

  it('names each pocket option, with the list built from the constant', () => {
    expect(unnamed(cutout, POCKET_OPTIONS)).toEqual([]);
    expect(cutout).toContain(POCKET_OPTIONS.join(', '));
  });

  it('names each head that a pocket change path takes', () => {
    expect(unnamed(cutout, POCKET_HEADS)).toEqual([]);
    expect(cutout).toContain('"fingerAccess.<n>" with {id}, or the pocket id alone,');
  });

  it('names the form that a fix takes', () => {
    expect(cutout).toContain('"applyFix.<n>" with {id}, or the pocket id alone,');
    expect(cutout).toContain('applyFix.1 with {id}, or the pocket id alone,');
    expect(cutout.match(/\{id, kind\} when a pocket has both/g)).toHaveLength(2);
  });

  it('names each property of a new pocket and a new path pocket', () => {
    const properties = [...Object.keys(newPocket.shape), ...Object.keys(newPathPocket.shape)];
    expect(properties).toEqual(expect.arrayContaining(['points', 'holes', 'd']));
    expect(unnamed(cutout, properties)).toEqual([]);
  });

  it('gives a new pocket a key for each option', () => {
    expect(POCKET_OPTIONS.filter((option) => !(option in newPocket.shape))).toEqual([]);
    expect(POCKET_OPTIONS.filter((option) => !(option in newPathPocket.shape))).toEqual([]);
  });

  it('names each head that the design tool sends to its own call', () => {
    expect(OWN_CALL_HEADS).toEqual([
      'arrange',
      'align',
      'distribute',
      'center',
      'fit',
      'flip',
      'applyFix',
      'smooth',
    ]);
    expect(unnamed(design, OWN_CALL_HEADS)).toEqual([]);
    // The tool's own description lists them too; the pockets field is where the model writes them.
    const schema = appTool('propose_design_changes').input_schema as {
      properties: { pockets: { description: string } };
    };
    expect(unnamed(schema.properties.pockets.description, OWN_CALL_HEADS)).toEqual([]);
  });

  it('skips a name that only a pattern or an enum holds', () => {
    const tool: ToolWithSchema = {
      description: 'Moves a pocket.',
      input_schema: z.toJSONSchema(
        z.object({ path: z.string().regex(/^scoop$/), kind: z.enum(['split']) })
      ),
    };
    expect(names(toolText(tool), 'scoop')).toBe(false);
    expect(names(toolText(tool), 'split')).toBe(false);
    expect(names('clearanceMm', 'clearance')).toBe(false);
  });

  it.each(Object.entries(OPEN_PROPERTIES))(
    'leaves open only the allowed properties of %s',
    (name, allowed) => {
      expect(untypedProperties(appTool(name).input_schema)).toEqual(allowed);
    }
  );
});

describe('the propose_changes text that the model reads', () => {
  it('leaves the drawer margin to the app rules, as the docs door cannot hand it to the app', () => {
    expect(appTool('propose_changes').description).not.toContain('extendToMargin');
    expect(JSON.stringify(appTool('propose_changes').input_schema)).toContain('extendToMargin');
    const docs = toolDefinitions(corpus, true, 'docs').find(
      (tool) => 'name' in tool && tool.name === 'propose_changes'
    );
    const schema = docs !== undefined && 'input_schema' in docs ? docs.input_schema : null;
    expect(schema).not.toBeNull();
    expect(JSON.stringify(schema)).not.toContain('extendToMargin');
  });

  it('takes a slant in the app door only', () => {
    expect(JSON.stringify(appTool('propose_changes').input_schema)).toContain('endSupport');
    const docs = toolDefinitions(corpus, true, 'docs').find(
      (tool) => 'name' in tool && tool.name === 'propose_changes'
    );
    const schema = docs !== undefined && 'input_schema' in docs ? docs.input_schema : null;
    expect(schema).not.toBeNull();
    expect(JSON.stringify(schema)).not.toContain('endSupport');
  });

  it('takes a drawer shape in the app door only', () => {
    expect(JSON.stringify(appTool('propose_changes').input_schema)).toContain('setDrawerOutline');
    const docs = toolDefinitions(corpus, true, 'docs').find(
      (tool) => 'name' in tool && tool.name === 'propose_changes'
    );
    const schema = docs !== undefined && 'input_schema' in docs ? docs.input_schema : null;
    expect(schema).not.toBeNull();
    expect(JSON.stringify(schema)).not.toContain('setDrawerOutline');
  });

  it('names setGridShift with its unit, its sign and the shaped drawer that it needs', () => {
    const tool = appTool('propose_changes');
    expect(tool.description).toBeDefined();
    for (const part of [
      'setGridShift',
      'only in a shaped drawer',
      'in mm',
      'a positive x moves the grid to the right and a positive y to the back',
    ]) {
      expect(tool.description).toContain(part);
    }
  });

  it('names setPrintBed as the call for the print bed, in mm', () => {
    const tool = appTool('propose_changes');
    for (const part of ['setPrintBed', 'Print bed field', 'in mm', 'the call for the print bed']) {
      expect(tool.description).toContain(part);
    }
  });

  it('names setLowProfileBase as a layout setting that changes each bin', () => {
    const tool = appTool('propose_changes');
    for (const part of ['setLowProfileBase', 'Low-profile base', 'each bin']) {
      expect(tool.description).toContain(part);
    }
  });
});
