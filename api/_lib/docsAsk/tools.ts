import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { pageAt } from './corpus.js';
import type { AskCorpus, AskLabels, AskPage } from './corpus.js';
import {
  BASEPLATE_PARAMS_KEYS,
  DESIGN_BINS_MAX,
  PARTS_BIN_TEXT,
  REFUSED_DESIGN_PATHS,
  appReadMyLayoutInput,
  binSizeForInput,
  drawerFitInput,
  listMyDesignsInput,
  proposeAppearanceChangesInput,
  proposeBaseplateChangesInput,
  proposeCutoutChangesInput,
  proposeDesignChangesInput,
  listMyLayoutsInput,
  optionalDesignSettings,
  planLayoutInput,
  publicPlanLayoutInput,
  printEstimateInput,
  printerBedInput,
  proposeChangesInput,
  publicProposeChangesInput,
  readMyBaseplateInput,
  readMyCutoutsInput,
  findBuildCauseInput,
  readPhotoOutlinesInput,
  readMyDesignInput,
  readMyLayoutInput,
  readMySettingsInput,
  renameItemsInput,
  createBinDesignsInput,
  sendReportInput,
  manageItemInput,
  RENAMES_MAX,
  openExportInput,
  openCopySettingsInput,
  seePreviewInput,
  seeLayoutInput,
  seePhotoInput,
  runBinSizeFor,
  runDrawerFit,
  runPlanLayout,
  runPrintEstimate,
  runPrinterBed,
  runSplitPlan,
  splitPlanInput,
} from '../agent/index.js';
import type { PlanView } from '../agent/index.js';
import { pageExcerpt } from './pageExcerpt.js';
import { localeName } from './prompt.js';
import { createSearch, pageSections } from './search.js';

export type ToolName =
  | 'read_page'
  | 'search_docs'
  | 'drawer_fit'
  | 'plan_layout'
  | 'split_plan'
  | 'bin_size_for'
  | 'print_estimate'
  | 'printer_bed';
export const TOOL_NAMES: readonly ToolName[] = [
  'read_page',
  'search_docs',
  'drawer_fit',
  'plan_layout',
  'split_plan',
  'bin_size_for',
  'print_estimate',
  'printer_bed',
];
/** Which panel asks: the docs site, or the app, where Ask AI can also change a layout. */
export type Door = 'docs' | 'app';

/**
 * yours: a read of the reader's own data, in their browser.
 * change: changes to the reader's layout, which they apply in the app.
 */
export type StepKind = 'read' | 'search' | 'check' | 'plan' | 'yours' | 'change';

/** A step label as a key and its values, for a panel that shows it in the reader's language. */
export interface StepText {
  readonly key: string;
  readonly vars?: Readonly<Record<string, string>>;
}

export const STEP_KINDS: Readonly<Record<ToolName, StepKind>> = {
  read_page: 'read',
  search_docs: 'search',
  drawer_fit: 'check',
  plan_layout: 'plan',
  split_plan: 'check',
  bin_size_for: 'check',
  print_estimate: 'check',
  printer_bed: 'check',
};

export const PLACEHOLDER_LABELS: Readonly<Record<StepKind, string>> = {
  read: 'Opening a page',
  search: 'Searching the docs',
  check: 'Checking a drawer',
  plan: 'Planning a drawer',
  yours: 'Asking to read your data',
  change: 'Preparing changes to your layout',
};

export const placeholderText = (kind: StepKind): StepText => ({ key: `placeholder.${kind}` });

export interface ToolRun {
  readonly content: string;
  readonly isError: boolean;
  /** What the panel's step timeline shows for the call. */
  readonly label: string;
  /** The label as a key, for a panel that translates it. */
  readonly step?: StepText;
  /** The page that a read opened. */
  readonly link?: string;
  /** What the panel draws for a plan_layout call. */
  readonly plan?: PlanView;
  /** A JPEG, base64, that the model sees beside the content: a picture for its own question only. */
  readonly image?: string;
}

export type ToolRunner = (name: string, input: unknown, locale: string) => ToolRun;

export function toolResult(id: string, run: ToolRun): Anthropic.Beta.BetaToolResultBlockParam {
  return {
    type: 'tool_result',
    tool_use_id: id,
    content:
      run.image === undefined
        ? run.content
        : [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/jpeg', data: run.image },
            },
            { type: 'text', text: run.content },
          ],
    ...(run.isError ? { is_error: true } : {}),
  };
}

const SEARCH_LIMIT = 6;

function inputSchema(schema: z.ZodType): Anthropic.Beta.BetaTool.InputSchema {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io: 'input' });
  return rest as Anthropic.Beta.BetaTool.InputSchema;
}
const PLAN_LAYOUT_SCHEMA = inputSchema(planLayoutInput);
// The docs door cannot read designs, so its plan bins name none, and its request stays byte for byte.
const DOCS_PLAN_LAYOUT_SCHEMA = inputSchema(publicPlanLayoutInput);
const PROPOSE_CHANGES_SCHEMA = inputSchema(proposeChangesInput);
const DOCS_PROPOSE_CHANGES_SCHEMA = inputSchema(publicProposeChangesInput);

const ASKS_FIRST =
  "It runs in the reader's browser and asks them first, so they may decline. What it returns is their own data.";

const MERGE_BINS =
  "With mergeBins, the ids of 2 or more bins of one layer, it also says whether the app's own merge makes one bin of them: the size and the compartments of the new bin and what the merge changes, or why the app refuses it. ";

// Per-call guidance lives in the tool result, not SYSTEM_PROMPT, whose bytes
// head every cached request. The `?drawer=` link stays out of it: the plan map
// is the one way into the app that an answer shows.
export const OPEN_DRAWER_HINT =
  'So the reader can open this drawer in the app: pick the one grid that you recommend, whole or half units. A limit that the reader gave earlier in the chat comes first, such as a largest grid, whole units only or a bin height. Call plan_layout with this drawer as the reader measured it (width, depth, the height if they gave one, and their unit), a bin for each kind of thing that the chat names for this drawer, in this message or an earlier one (bins: [] only when it names none), and halfGrid: true only for the half-unit grid. With a drawer, plan_layout fits the largest grid that the drawer holds. So when the largest grid that the reader allows is smaller, give grid with that size and no drawer. With grid, give the drawer height as whole height units of 7 mm, rounded down, or leave it out. In the answer, say plainly which grid you recommend and name its size, then end with the [[plan:…]] line. Write no other link to the app.';

const readPageInput = z.object({ link: z.string().max(200) }).strict();
// A list that does not parse opens the full page: a refusal would use up a round.
const readSectionsInput = readPageInput.extend({
  sections: z.array(z.string()).optional().catch(undefined),
});
const READ_PAGE_INPUTS: Readonly<
  Record<Door, z.ZodType<{ link: string; sections?: string[] | undefined }>>
> = { docs: readPageInput, app: readSectionsInput };
const searchInput = z.object({ query: z.string().min(1).max(200) }).strict();

// Listed last, after the tools that the MCP door also lists.
const PROPOSE_CHANGES_TOOL: Anthropic.Beta.BetaToolUnion = {
  name: 'propose_changes',
  description:
    "Change the reader's open layout: add, resize, relabel, move, stash or delete bins, add categories or layers, resize the grid, and shift the grid in a shaped drawer. A grid resize or shift sends the bins that no longer fit to the stash. setGridShift works only in a shaped drawer, one with a custom outline; a rectangle drawer refuses it. Its x and y are in mm, not grid units: a positive x moves the grid to the right and a positive y to the back, within the limits that read_my_layout gives. setHalfUnitEdge moves the half column (column left or right) or the half row (row front or back) of a grid whose width or depth ends in a half unit, as the Half-unit edge position buttons do; read_my_layout names where they are. Bins keep their x and y, so a bin that lines up with the whole cells is half a unit off after the move: move it by half a unit in the same call. setLowProfileBase turns the layout's Low-profile base on (enabled true) or off: the baseplate is lower and each bin with Gridfinity feet gains room inside at the same height, so it changes each bin of the layout. It moves no bin. In the bin designer, this is the call for a low-profile bin. setPrintBed sets the layout's print bed in mm, as its Print bed field does: give depth only for a bed that is not square. The baseplate splits to fit the bed, and the checks flag a bin that is larger than it. It moves no bin. In the baseplate tool, this is the call for the print bed. The panel shows the changes on the reader's layout. In the app, they apply them with one click, and one Undo reverts all of them; on the docs, the panel opens them in the app, where the reader applies them. Read the layout with read_my_layout first and name its bins, layers and categories by the ids that it returns, or by the ref of an earlier op in the same call. Positions and sizes are in grid units from the front-left corner, as read_my_layout gives them, and heights in height units. The app checks each op as a real edit and refuses one that cannot apply, such as a bin over another bin or off the grid: fix the ops and call it again. Use it only when the reader asks you to change their layout.",
  input_schema: PROPOSE_CHANGES_SCHEMA,
};

// Listed after the tools that both doors share, so the docs door's cached prefix stays as it is.
// The reads come first, then the act.
const APP_ONLY_TOOLS: readonly Anthropic.Beta.BetaToolUnion[] = [
  {
    name: 'list_my_designs',
    description: `List the reader's own saved bin designs, most recent first: the name, the id, the size, how many bins in the open layout link to it, with the one open in the bin designer marked. Use it to find which design the reader means. ${ASKS_FIRST}`,
    input_schema: inputSchema(listMyDesignsInput),
  },
  {
    name: 'read_my_design',
    description: `Read one of the reader's own bin designs: every setting as the bin designer stores it, and how many bins in the open layout link to it. Without designId it reads the design open in the bin designer, with edits that are not saved yet, and what the designer shows about it: whether the build failed and its message, and the build's warnings (a label caption that does not print, strokes too thin for the nozzle). Each read also gives sizes in mm from the numbers that the build uses: the outside and inside sizes, the corner radii, how high the floor, dividers, label tabs, walls and stacking lip reach, and the size of a lid. ${ASKS_FIRST}`,
    input_schema: inputSchema(readMyDesignInput),
  },
  {
    name: 'read_my_baseplate',
    description: `Read the baseplate settings of the reader's open layout: the grid, the measured drawer, the print bed, and every setting as the baseplate generator stores it, such as padding, magnets, connectors and the split. It also lists the saved baseplates with their ids. ${ASKS_FIRST}`,
    input_schema: inputSchema(readMyBaseplateInput),
  },
  {
    name: 'read_my_cutouts',
    description: `Read the pockets on the floor of the bin design open in the bin designer: each pocket's id, shape, label, position and size in mm, its depth and its group, and the floor's size inside the walls. x and y are a pocket's lower-left corner from the left and the front inner walls. Only a solid bin cuts pockets. It also lists the raised shapes that stand on the floor of a hollow bin, such as pegs and posts, with the height of each. Use it when the reader asks about the pockets, cutouts or raised shapes of the open design, before you suggest where a new one fits. ${ASKS_FIRST}`,
    input_schema: inputSchema(readMyCutoutsInput),
  },
  {
    name: 'find_build_cause',
    description: `Find what breaks the build of the bin design open in the bin designer, as the designer's Find the cause button does. The app builds the design again in the reader's browser with one feature or pocket off at a time, and names the first one whose removal lets it build, with the change that fixes it: a propose_design_changes call for a feature, or a propose_cutout_changes call that hides a pocket. It can take some minutes. Use it when the build of the open design failed and the reader asks why, or asks you to fix it, unless read_my_design says that the 3D engine did not load. ${ASKS_FIRST}`,
    input_schema: inputSchema(findBuildCauseInput),
  },
  {
    name: 'read_photo_outlines',
    description:
      "Measure the tools in the photo that the reader sent in this chat. The app traces the photo in the reader's browser, or an AI model outlines it when the reader's setting allows that, and returns each outline that it finds: the long and the short side, and where the outline lies in the photo. The sizes are in mm when the photo shows something that gives a scale: a sheet of paper under the tools, a bank card next to them or the app's calibration sheet. Use it before you size a pocket for a tool in a photo. The read also gives each outline a trace id, and propose_cutout_changes cuts a pocket with the outline of that id. Give known when the reader gives the real size of one tool, or when a read says that its scale is wrong: the outline id of that tool, or longest for the longest tool, and its real long side in mm. The read then scales every outline of the photo by that length, for this read only. In the answer, name the outline that you used and give the new size of each tool.",
    input_schema: inputSchema(readPhotoOutlinesInput),
  },
  {
    name: 'propose_baseplate_changes',
    description: `Change the baseplate settings of the reader's open layout, such as padding, magnets, screws, connectors, corners, the split and stack printing. Read them with read_my_baseplate first. Each change sets one path to a value in the units that read_my_baseplate names, and null removes an optional setting. The path starts with one of these keys, also one that the read does not show because it is not set yet: ${BASEPLATE_PARAMS_KEYS.join(', ')}. Set a whole object when it is not there yet. gridShiftX and gridShiftY move the grid inside a shaped drawer, in mm from where it aligns by itself: a positive gridShiftX moves it to the right and a positive gridShiftY to the back. They need a drawer with a custom shape and a plate that syncs with the layout, and read_my_baseplate gives their limits; in a rectangle drawer the padding sets the margins. When the reader wants the grid centered or the margins even in a rectangle drawer, give center equalMargins and no padding in set: the app does the math and keeps the size of the plate. When the grid keeps a half cell, the result gives the grid that center wholeCells makes, with its margins and the bins that go to the stash. Offer it, and give center wholeCells only when the reader asks for whole cells or accepts that offer. lowProfileBase, true or false, turns on or off Low-profile base: the plate is lower and each bin with Gridfinity feet gains room inside at the same height. lowProfileBase is on the layout, not the plate, so it changes each bin of the layout too. With connectorNubs on and connectorStyle snapClip, a low plate is too thin for snap clips, so the app refuses lowProfileBase true unless the same change picks another connectorStyle or sets magnetHoles or solidFloor to true. The reader sees the plate change on the baseplate page and applies it with one click, and one Undo reverts all of it. The drawer size belongs to the layout, not the plate. Only center wholeCells changes it, when the plate syncs with the layout. The app checks each value and refuses one that is out of range: fix it and call again. Use it only when the reader asks you to change their baseplate.`,
    input_schema: inputSchema(proposeBaseplateChangesInput),
  },
  {
    name: 'propose_design_changes',
    description: `Change the bin design open in the bin designer, make a new design, or copy the open design. target new starts from the designer defaults. target copy makes a new design from the open design, with each of its settings and pockets, under the name in name, then applies set and pockets to the copy; set may be empty for a copy as it is. The open design does not change, its linked bins stay linked to it, and no bin links to the copy. Read the open design with read_my_design first, and name each setting by its path in that read, such as height, label.enabled or walls.left.depth, with values in the units that the read names; null removes an optional setting. A read leaves out an optional setting that is not set. The optional settings, with the keys of an object in braces: ${optionalDesignSettings()}. The tool refuses these paths and each path below them: ${REFUSED_DESIGN_PATHS.join(', ')}; the cutout editor, the open layout or the designer panel sets them. Set compartments field by field, such as compartments.cols and compartments.rows for equal compartments. For a compartment of a certain size in mm, or a divider that is not in the middle, give compartmentSizes instead: the app places the dividers, and moves the bin to Bento when a divider leaves the grid. To merge compartments, give compartmentMerges, alone or beside the new grid or sizes in the same call. A new grid or new sizes drop the merges that the design has, so give those that must stay again. It cannot split a merged compartment: the reader does that in the designer. Text: compartments.compartmentTexts lists the caption on the label tab of each compartment by its id in compartments.cells, and label.enabled true prints the tabs. The cells go row by row from the front, each row from the left, and a new grid from compartments.cols or compartments.rows numbers them 0, 1, 2 and so on in that order, so one call can set the grid and its captions. Beside compartmentMerges, captions and floor raises count the compartments after the merges, in the same order: a merged one counts once, at its front left cell. To fill a compartment or raise its floor to a height, set compartments.floorRaises: a list of mm above the normal floor, by the same ids, such as [20, 0], where 0 raises nothing. With label.span true, label.rowTexts holds one caption for each row instead, from the front. surfaceText.walls.front, surfaceText.walls.back, surfaceText.walls.left and surfaceText.walls.right hold the text on each outer wall, surfaceText.lidText the text on top of the lid, and surfaceText.floorText the text on the floor of a standard bin. surfaceText.floorTextFromBin true prints the layout label of each linked bin on its floor instead, and floorText where a bin has no label. A design with no text has none of these settings in its read. The cutouts list is not a setting here: to add or change pockets in the same card, such as when the bin must become solid (style solid) or bigger for them first, give the pocket changes in pockets, which runs them on the design after the settings. To add or change raised shapes, such as pegs or a short inside wall, in the same card as settings or compartments, give them in raised. pack packs every pocket and sets the bin to the smallest size that holds them, larger or smaller than now. pockets takes the pocket edits and tool sets of propose_cutout_changes; arrange, align, distribute, center, fit, flip, applyFix and smooth ops go in their own propose_cutout_changes call after this one. A knife block's handle rest is the knifeRest.enabled setting in set (true turns it on). It carries the handles past the wall that the open ends of the knife slots exit through, so it needs a solid bin with at least one knife slot that has an open end. One call can add the knife slots in pockets and turn on the rest in set. No setting removes a wall. When the reader asks to remove a wall or to open one side of a bin, propose the largest U-shaped wall cutout on that wall: walls.enabled true, walls.shape u-shape, and width 100 and depth 100 (percent) on that side. Also set widthMm and depthMm null on that side, because a size in mm wins over the percent. Also set enabled on each of walls.front, walls.back, walls.left and walls.right, true on the open side only: a design keeps cutout sizes on the other sides, and walls.enabled turns them on too. ${PARTS_BIN_TEXT} The bin designer shows the change as a preview, and the reader applies it with one click; one Undo in the designer reverts it, and placed bins that link to the design resize with it. The app checks each value with the designer's own rules and refuses a value out of range: fix it and call again. It refuses a variant of another design: change the parent instead. To make several designs, such as a design for each bin size, make them in one call: with target new or copy, more lists up to ${DESIGN_BINS_MAX - 1} more designs, each with its own name and set on the same base as the first. The reader sees them on one card, and Apply saves them in order and opens the first; the result gives the id of each. This call links no bins: after Apply, link placed bins to the new designs in a later propose_changes call, with set.design on each bin. Use it only when the reader asks you to change a design or make one.`,
    input_schema: inputSchema(proposeDesignChangesInput),
  },
  {
    name: 'propose_cutout_changes',
    description:
      "Add, change or remove pockets on the floor of the bin design open in the bin designer. Read the pockets with read_my_cutouts first, and name a pocket by its id from that read. Each change sets one field of a pocket (x, y, width, depth and cutDepth in mm, rotation in degrees clockwise, or label) or one of its options, such as its clearance, scoop, split, repeat or open sides, removes a pocket with null, or adds a rectangle, circle, slot, polygon or trapezoid at new.1, new.2 and so on. A trapezoid suits a tapered tool such as a chisel blade: its width is the wider end, and its taper narrows the other end. A new pocket of shape path with a trace id from read_photo_outlines takes the outline of that tool from the reader's photo. A change at toolSet.1, toolSet.2 and so on adds a set of combination wrench or L-shaped hex key pockets as the cutout editor's Add a tool set makes it, with metric or SAE sizes from its catalog, where the editor puts it. When the set needs a bigger or taller bin, the app refuses and names the propose_design_changes call that makes room. Changes at arrange.1, align.1, distribute.1 and center.1 run the cutout editor's Auto-arrange, align, distribute and center tools on the pockets that ids names, on whole groups. fit.1 packs every pocket as for the smallest bin and keeps the bin's size; to pack and resize the bin in one card, use pack in propose_design_changes instead. flip.1 mirrors pockets left to right or front to back, which a rotation cannot do. applyFix.1 with {id}, or the pocket id alone, applies the cutout editor's own fix for a thin floor or thin islands that /check names; give {id, kind} when a pocket has both. smooth.1 cleans up a traced or drawn outline with the cutout editor's Outline tool, and never makes the pocket tighter. The app refuses an arrangement that puts a pocket past the floor, with the room that fits it, or that puts pockets on each other or leaves under 1.2 mm of plastic between pockets or in a wall. Only a rectangle, circle, slot, polygon or trapezoid takes a new width or depth, and only a trapezoid takes a taper. A caption takes no cutDepth, and a new label recentres a caption on its old center, which the app refuses when that moves it off the floor. A new pocket of shape knifeSlot adds a knife slot from the cutout editor's knife presets, with the handle side whose open end exits through a wall; set says which wall, and how to place the slot there. A knife slot turns only by quarter turns. The bin designer shows the change, the cutout editor marks it with ghost pockets, and the reader applies it with one click; one Undo in the designer reverts it. The app checks each value with the cutout editor's own limits and refuses one that does not fit: fix it and call again. Only a solid bin cuts pockets, and the tool refuses a variant of another design: change the parent instead. With board raised, it adds, changes or removes the raised shapes that stand on the floor of a hollow bin instead, such as pegs and posts. Use it only when the reader asks you to change the pockets or the raised shapes.",
    input_schema: inputSchema(proposeCutoutChangesInput),
  },
  {
    name: 'propose_appearance_changes',
    description:
      "Change the reader's settings on this device. General: startIn, the tool that the app opens at launch; locale, the language of the app (auto, which follows the browser, or a code such as de, fr, ja or pt-BR); measureUnit, the unit of the sizes that the app shows (mm, cm or in); showUpdateSummaries. The SpaceMouse section of General: spaceMouse.enabled, which turns on navigation with a 3Dconnexion SpaceMouse; spaceMouse.sensitivity, from 0.1 to 5; spaceMouse.translateSpeed (pan and zoom) and spaceMouse.rotateSpeed (orbit), each from 0 to 3; each of these is 1 by default, and a lower value moves the view less. The invert switches spaceMouse.invert.panX, spaceMouse.invert.panY, spaceMouse.invert.zoom, spaceMouse.invert.orbitH and spaceMouse.invert.orbitV reverse one axis each. Appearance: the theme (dark, light or system), the accentColor of buttons and other controls, the uiDensity, and the previewBackground, which is the color behind the model in the bin designer and baseplate 3D previews. The preview background takes theme, which follows the theme, or any hex color. Accessibility: reduceMotion, highContrast and distinguishCategoriesByPattern. Defaults, which only a new layout starts from: defaultDrawerWidth, defaultDrawerDepth (grid units), defaultDrawerHeight, defaultLayerHeight (height units), defaultGridUnitMm, defaultPrintBedSize and defaultPrintBedDepth (mm; null makes the bed square). Print & material, which the print estimates read: printSettings.currency, printSettings.filamentCostPerKg, printSettings.layerHeightMm, printSettings.infillPercent, printSettings.nozzleSizeMm, printSettings.maxPrintHeightMm (the build height in mm, which caps the plates in one tower of a stacked baseplate print) and splitMode. For a price in another currency, such as 22 pounds a kilogram, set printSettings.currency (GBP) and printSettings.filamentCostPerKg (22) in one call; a currency alone resets the price to the typical one in it. Labs, each true to turn the feature on or false to turn it off: labs.places (say what each bin holds and find it in any layout), labs.sliding_tray (a rail on a bin with a tray that slides along it) and labs.show_generation_perf (an overlay of generation timings in the bin designer). The 3D engine switch is not one of them: it needs a reload, so the reader switches it in Settings, on the Labs tab. The layout editor's sidebar: halfGridMode, true for half-unit steps in the size and place of each bin. The app keeps it on while a bin on the grid has a half-unit size or place. The app shows the theme, the accent and the background while the card waits, and the other settings at Apply. The reader applies the card from any tool, and its own Undo reverts it. Saved and shared images keep the theme background. Use it only when the reader asks you to change one of these settings.",
    input_schema: inputSchema(proposeAppearanceChangesInput),
  },
  {
    name: 'rename_item',
    description: `Rename one of the reader's saved layouts or bin designs on this device. list_my_layouts gives the id of each layout, with the open one marked, and list_my_designs the id of each design. A layout name has 64 characters at most, and a design name 100. The card shows the old and the new name, and the reader applies it from any tool. The new name shows in the library and in the open editor, and sync takes it to their other devices. The Undo on the card restores the old name. The app refuses an id that the device does not hold, and the name that the item has already. It renames no folder, chat or cutout library item. To rename several items, rename them in one call: more lists up to ${RENAMES_MAX - 1} more items, each with its own kind, id and name. The reader sees them on one card, Apply renames them in order, and one Undo restores each old name. Use it only when the reader asks for the new name.`,
    input_schema: inputSchema(renameItemsInput),
  },
  {
    name: 'manage_item',
    description:
      "Start, copy, open or delete the reader's saved items on this device. action new starts an empty saved layout and opens it. action duplicate copies a saved layout, bin design or baseplate into the library, and opens nothing. action open opens a saved layout in the layout editor or a saved design in the bin designer, or makes the open layout use a saved baseplate. list_my_layouts gives the id of each layout, list_my_designs of each design, and read_my_baseplate of each saved baseplate. The card names the item, and the reader applies it from any tool. The app saves the open item first. action delete deletes saved layouts and bin designs, with their history: put every item of the request in one call, with more for the others, 20 at most. The card lists the name, the size and the last change of each. The app refuses the open layout, the open design, a design that a bin of a saved layout uses, and a design that has linked variants. Only a change of baseplate and a delete have an Undo on their card, and the Undo of a delete ends when the reader closes or reloads the app. For a new bin design, or for a copy of the open design with changes, call propose_design_changes instead, and for a drawer planned from its contents plan_layout. It deletes no baseplate. Propose a delete only for items that the reader named or described, never as a cleanup of your own idea. Use this tool only when the reader asks for the new item, the copy, the delete or the other item, or when a change that they ask for is for a saved item that is not open.",
    input_schema: inputSchema(manageItemInput),
  },
  {
    name: 'create_bin_designs',
    description:
      "Make a saved bin design for each bin of the open layout that links to none, and link the bins to them, so that the layout exports with every bin. Bins of the same width, depth and height share one plain, upright design with the reader's default settings. A bin with a custom shape, or one that extends into the drawer margin, gets a design with that shape. It takes no input: the app finds the bins. The card lists the size of each design and how many bins get it, and the reader applies it from any tool. One Undo removes the links, and the designs stay in the library. Bins that link to a design do not change. The app refuses a layout whose bins all link to a design, and one in a shared room. Use it when the reader wants to print or export a layout whose bins have no design, or asks for designs for all of its bins. For one design with settings that the reader describes, call propose_design_changes with target new instead.",
    input_schema: inputSchema(createBinDesignsInput),
  },
  {
    name: 'send_report',
    description:
      "Send the developers of the app a report in the reader's name: a problem with the app, or something that it lacks. The card shows the exact text, so never repeat it in a message, and nothing goes out until the reader presses Send report. The developers read it next to this chat. It is not public, and they cannot reply. Write it as the reader would, in the language of the reader, in a few plain sentences: for a problem, what they did, what happened and what they expected; for a request, what they want to do and what stops them now. Use only what the reader said and what you saw in this chat, and guess no cause. Leave out personal details, and the names and labels in their work unless the report needs one. One report for each call. The app refuses it while the reader does not share chats with the developers.",
    input_schema: inputSchema(sendReportInput),
  },
  {
    name: 'open_export',
    description:
      "Open an export window, with the file format and the split set from this chat. kind design gives the print file of the bin design that is open in the bin designer, and labelPlates the design's swappable label plates. kind layout gives one ZIP of the open layout, and baseplate the baseplate of the open layout; the app opens the layout planner or the baseplate page for them. kind designs gives one download with the print files of several saved designs: give their ids from list_my_designs in designIds, and the app opens the bin designer for it. kind design with sizes exports the open design at each size of the ranges, as the Several sizes view of the export window does: each size keeps every setting of the design, a size that is the same bin as another size after a quarter turn starts off, and a size that cannot hold the design is left out. The card shows what it exports, the format and the split, and the reader opens the window from it. Nothing downloads until the reader presses the download button in the window. The app refuses a format that the design cannot export: a design in more than one color takes 3MF only, and pockets from mesh files rule out STEP. It also refuses a split when the bin or the plate fits the reader's print bed, labelPlates when the design has no label plates, a layout with no bin that links to a saved design, a range past the designer's limits, ranges of more than 5000 sizes, and an id that the device does not hold. Use it when the reader asks to export, download or print the open design, the design in several sizes, several saved designs, the layout or the baseplate.",
    input_schema: inputSchema(openExportInput),
  },
  {
    name: 'open_copy_settings',
    description:
      'Open the Copy settings window of the bin designer, with the design to copy from, the designs to copy to and the ticked settings set from this chat. It copies settings such as the walls, the base, magnets, a scoop or the colors from one saved bin design to others: each design keeps its own size and contents unless the settings name them. The card shows the design to copy from, how many designs change and which settings, and the reader opens the window from it. Nothing changes until the reader presses Copy in the window. The window then keeps the old settings of each design as a version, and its message has an Undo for all of them. The app refuses an id that the device does not hold or that is not a bin design, a linked variant (copy to its parent), the design to copy from among the designs to copy to, and a copy that changes no design. Use it when the reader asks to give one or more saved designs the same settings as one design, or to give the open design the settings of another one: fromId is then the other design, and toIds holds the id of the open design. An open design that was never saved cannot be in toIds, so tell the reader to click Copy settings in the header, then From another design, which saves it first.',
    input_schema: inputSchema(openCopySettingsInput),
  },
  {
    name: 'see_preview',
    description: `See the 3D preview of the bin design that is open in the bin designer, as a picture from the reader's camera, as the reader sees it now. With view, the picture is from a fixed camera framed on the whole bin, such as the underside for the feet; a phone takes no view. Use it when the reader asks how the design looks, or about something that they see in the preview and a read does not settle, such as a part that looks wrong. The picture shows what the preview draws; take sizes from read_my_design. At most 2 pictures each question. ${ASKS_FIRST}`,
    input_schema: inputSchema(seePreviewInput),
  },
  {
    name: 'see_layout',
    description: `See the grid of the layout that is open in the layout planner, as a picture of what the reader sees now: the bins in their colors with their labels, at the reader's zoom. Use it when the reader asks how the layout looks, or about something that they see on the grid and a read does not settle. The picture shows what the grid draws; take positions and sizes from read_my_layout. It counts toward the same 2 pictures each question as see_preview. ${ASKS_FIRST}`,
    input_schema: inputSchema(seeLayoutInput),
  },
  {
    name: 'see_photo',
    description:
      'See the newest photo of this chat again. A photo comes to you with its own question only, so call this when a later question is about what the photo shows, such as another tool in it, and your earlier answers do not settle it. Do not call it when the photo came with this question: you see it already. The picture gives no sizes; take them from read_photo_outlines, which also works in a later question. It counts toward the same 2 pictures each question as see_preview. The reader agreed to it when they sent the photo, so the app does not ask them.',
    input_schema: inputSchema(seePhotoInput),
  },
];

/**
 * The docs door lists the tools that the app door lists, less the design and
 * baseplate reads; a door changes what the browser does with a call.
 * `changes: false` leaves out propose_changes.
 */
export function toolDefinitions(
  corpus: AskCorpus,
  changes = true,
  door: Door = 'docs'
): Anthropic.Beta.BetaToolUnion[] {
  const tools = listedTools(corpus, door);
  const change =
    door === 'app'
      ? PROPOSE_CHANGES_TOOL
      : { ...PROPOSE_CHANGES_TOOL, input_schema: DOCS_PROPOSE_CHANGES_SCHEMA };
  const listed = changes ? [...tools, change] : tools;
  return door === 'app' ? [...listed, ...APP_ONLY_TOOLS] : listed;
}

function readPageTool(corpus: AskCorpus, door: Door): Anthropic.Beta.BetaTool {
  const link = { type: 'string', enum: Object.keys(corpus.pages) };
  const sections = {
    type: 'array',
    items: { type: 'string' },
    description: 'Anchors from the page map, such as #start-with-these-rules.',
  };
  return {
    name: 'read_page',
    description:
      door === 'app'
        ? 'Open the sections of one docs page that the answer needs: their text with the anchor on each heading, their captures as [[capture:id]], and their control labels as [[ui:Label]]. For a reader who is not reading English, it also lists each label in their language. Pass the link from the page map, and in sections the anchors that the map lists for that page. Name each section that the answer needs in one call: for a bin for pliers, /concepts/choose-a-bin with #start-with-these-rules and #hand-tools. The result has the introduction of the page, those sections, and the anchors of the sections that it leaves out. Open a section that it leaves out before you say that the docs do not have a fact. Without sections it opens the full page, for a question about all of it.'
        : 'Open one docs page in full: its text with the anchor on each heading, its captures as [[capture:id]], and its control labels as [[ui:Label]]. For a reader who is not reading English, it also lists each label in their language. Pass the link from the page map, such as /baseplates/splitting.',
    input_schema: {
      type: 'object',
      properties: door === 'app' ? { link, sections } : { link },
      required: ['link'],
      additionalProperties: false,
    },
    eager_input_streaming: true,
  };
}

function listedTools(corpus: AskCorpus, door: Door): Anthropic.Beta.BetaToolUnion[] {
  return [
    readPageTool(corpus, door),
    {
      name: 'search_docs',
      description:
        'Search the text of every docs section. Returns the best sections, each with its page link, URL with anchor, and a snippet. Use it to find a detail that the page map does not place.',
      input_schema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'A few English keywords: the docs are in English.',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      eager_input_streaming: true,
    },
    {
      name: 'drawer_fit',
      description:
        "Run the Layout Tool's own drawer calculator. Give the inside width and depth of a drawer, and its height when known. Returns the whole-unit grid, a tighter half-unit grid when one fits, the spare room, and the tallest bins for stacks of 1, 2 and 3 with the default baseplate.",
      input_schema: inputSchema(drawerFitInput),
      eager_input_streaming: true,
    },
    {
      name: 'plan_layout',
      description:
        "Plan a whole drawer with the Layout Tool's own placement code. Give the measured drawer (or a grid size when there is no measurement) and a bin for each kind of thing to store, or no bins for the drawer alone. Give bins categories, and a use when the reader says how often they take from a bin. The app fits the grid and gives each category one block of straight rows where it fits. Categories with more occasional than everyday bins go behind the others where they can. Inside a block, an occasional bin never goes in front of an everyday bin, and short bins go toward the front where the rows allow. The app keeps the free space together where it can, and can set an occasional bin beside an everyday one to do so. If the blocks leave out more bins than placing the largest bins first does, the app places the largest bins first. It puts a bin on layer 2 only where bins below carry it, and sends bins that do not fit to the stash. Returns what it placed and stashed, the free space, and each category that needed more than one block. The panel draws the plan with a button that opens it in the app, so never write a link to it.",
      input_schema: door === 'app' ? PLAN_LAYOUT_SCHEMA : DOCS_PLAN_LAYOUT_SCHEMA,
      eager_input_streaming: true,
    },
    {
      name: 'split_plan',
      description:
        "Split a baseplate for a print bed with the baseplate generator's own planner. Give the grid in units and the bed size, and the padding in paddingMm when the plate has any, because padding can change the split. Returns whether the plate, with no magnets or connectors, prints in one piece, or its pieces, columns, rows and bed loads. Use it for every question about a baseplate on a printer.",
      input_schema: inputSchema(splitPlanInput),
    },
    {
      name: 'bin_size_for',
      description:
        'Look up the bin size that makers most often gave bins with each label in the app, such as "M3 screws". It is a habit, not a fact about the item: use it as a starting point when you size bins for plan_layout, and size from the item when a label has no common size.',
      input_schema: inputSchema(binSizeForInput),
    },
    {
      name: 'print_estimate',
      description:
        "Estimate filament, print time and filament cost for standard bins with the bin designer's own estimate. Give each bin's size in grid units and height units, and a count. Pass the reader's printer settings when read_my_settings returned them. The baseplate is not included.",
      input_schema: inputSchema(printEstimateInput),
    },
    {
      name: 'printer_bed',
      description:
        "Look up the print bed size of a 3D printer in the app's own printer list. Use it whenever the reader names their printer and the bed matters, before you say that you do not know its size or ask for it.",
      input_schema: inputSchema(printerBedInput),
    },
    {
      name: 'list_my_layouts',
      description: `List the reader's own saved layouts, most recent first: the name, the id, the grid size, and the bin and layer counts, with the one open in the app marked. Use it to find which layout the reader means. ${ASKS_FIRST}`,
      input_schema: inputSchema(listMyLayoutsInput),
    },
    {
      name: 'read_my_layout',
      description: `Read one of the reader's own layouts: its grid, measured drawer, print bed, magnets, layers, free cells on layer 1, each bin with its place, size, height, category and items, and the bins in the stash. Without layoutId it reads the layout open in the app. ${door === 'app' ? MERGE_BINS : ''}${ASKS_FIRST}`,
      input_schema: inputSchema(door === 'app' ? appReadMyLayoutInput : readMyLayoutInput),
    },
    {
      name: 'read_my_settings',
      description: `Read the reader's own unit and printer settings: the unit they measure in, their default print bed, the grid and height units, the nozzle, the layer height and the tallest print. ${ASKS_FIRST}`,
      input_schema: inputSchema(readMySettingsInput),
    },
  ];
}

function labelTable(
  page: AskPage,
  text: string,
  locale: string,
  labels: AskLabels,
  english: AskLabels
): string {
  if (locale === 'en') return '';
  const rows = page.labels
    .filter((key) => text === page.markdown || text.includes(`[[ui:${english[key]}]]`))
    .map((key) => [labels[key], english[key]] as const)
    .filter((row): row is readonly [string, string] => Boolean(row[0] && row[1]));
  if (rows.length === 0) return '';
  const language = localeName(locale);
  return `\n\n---\nLabels on this page, ${language} | English:\n${rows.map(([own, en]) => `- ${own} | ${en}`).join('\n')}`;
}

const searches = new WeakMap<AskCorpus, ReturnType<typeof createSearch>>();

export function searchFor(corpus: AskCorpus): ReturnType<typeof createSearch> {
  let search = searches.get(corpus);
  if (!search) {
    search = createSearch(
      Object.entries(corpus.pages).flatMap(([link, page]) =>
        pageSections(link, page.title, page.markdown)
      )
    );
    searches.set(corpus, search);
  }
  return search;
}

export function createToolRunner(
  corpus: AskCorpus,
  labelsFor: (locale: string) => AskLabels,
  english: AskLabels,
  origin: string,
  door: Door = 'docs'
): ToolRunner {
  const search = searchFor(corpus);
  return (name, input, locale) => {
    if (name === 'read_page') {
      const parsed = READ_PAGE_INPUTS[door].safeParse(input);
      const page = parsed.success ? pageAt(corpus, parsed.data.link) : undefined;
      if (!parsed.success || !page) {
        return {
          isError: true,
          label: PLACEHOLDER_LABELS.read,
          step: placeholderText('read'),
          content: 'Unknown page. Pass a link from the page map.',
        };
      }
      const text = pageExcerpt(page.markdown, parsed.data.sections);
      return {
        isError: false,
        label: `Reading ${page.group} › ${page.title}`,
        step: { key: 'readPage', vars: { group: page.group, title: page.title } },
        link: parsed.data.link,
        content: `${text}${labelTable(page, text, locale, labelsFor(locale), english)}`,
      };
    }
    if (name === 'search_docs') {
      const parsed = searchInput.safeParse(input);
      if (!parsed.success)
        return {
          isError: true,
          label: PLACEHOLDER_LABELS.search,
          step: placeholderText('search'),
          content: 'Give a query of 1 to 200 characters.',
        };
      const hits = search(parsed.data.query, SEARCH_LIMIT);
      const label = `Searching for “${parsed.data.query}”`;
      const step = { key: 'searchDocs', vars: { query: parsed.data.query } };
      if (hits.length === 0) return { isError: false, label, step, content: 'No section matches.' };
      return {
        isError: false,
        label,
        step,
        content: hits
          .map((hit, i) => {
            const url = `${pageAt(corpus, hit.link)?.url ?? ''}${hit.anchor ? `#${hit.anchor}` : ''}`;
            return `${i + 1}. ${hit.page}${hit.heading ? ` › ${hit.heading}` : ''} (${hit.link}, ${url})\n   ${hit.snippet}`;
          })
          .join('\n'),
      };
    }
    if (name === 'drawer_fit') {
      const parsed = drawerFitInput.safeParse(input);
      if (!parsed.success)
        return {
          isError: true,
          label: PLACEHOLDER_LABELS.check,
          step: placeholderText('check'),
          content: 'Give widthMm and depthMm as numbers.',
        };
      const d = parsed.data;
      const unit = d.unit === 'in' ? ' in' : ' mm';
      const size = [d.widthMm, d.depthMm, d.heightMm].filter((v) => v !== undefined).join(' × ');
      const fit = runDrawerFit(d, { origin });
      return {
        isError: fit.isError,
        label: `Checking a ${size}${unit} drawer`,
        step: { key: 'checkDrawer', vars: { size: `${size}${unit}` } },
        content: fit.isError ? fit.content : `${fit.content}\n${OPEN_DRAWER_HINT}`,
      };
    }
    if (name === 'plan_layout') {
      const parsed = (door === 'app' ? planLayoutInput : publicPlanLayoutInput).safeParse(input);
      if (!parsed.success) {
        return {
          isError: true,
          label: PLACEHOLDER_LABELS.plan,
          step: placeholderText('plan'),
          content: parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'plan'}: ${issue.message}`)
            .join('\n'),
        };
      }
      const run = runPlanLayout(parsed.data, { origin });
      const label = parsed.data.title ? `Planning “${parsed.data.title}”` : PLACEHOLDER_LABELS.plan;
      const step = parsed.data.title
        ? { key: 'planNamed', vars: { title: parsed.data.title } }
        : placeholderText('plan');
      if (run.isError || run.plan === null)
        return { isError: true, label, step, content: run.content };
      return {
        isError: false,
        label,
        step,
        content: `${run.content}\nPlan handle: ${run.plan.handle}.`,
        plan: run.plan,
      };
    }
    if (name === 'printer_bed') {
      const parsed = printerBedInput.safeParse(input);
      const labeled = { label: 'Looking up print bed sizes', step: { key: 'printerBeds' } };
      return parsed.success
        ? { ...runPrinterBed(parsed.data), ...labeled }
        : { isError: true, content: fieldErrors(parsed.error.issues), ...labeled };
    }
    if (name === 'split_plan' || name === 'bin_size_for' || name === 'print_estimate') {
      return runCalculator(name, input);
    }
    return {
      isError: true,
      label: 'Using a tool',
      step: { key: 'useTool' },
      content: `There is no tool named ${name}.`,
    };
  };
}

function fieldErrors(issues: readonly z.core.$ZodIssue[]): string {
  return issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('\n');
}

function runCalculator(
  name: 'split_plan' | 'bin_size_for' | 'print_estimate',
  input: unknown
): ToolRun {
  if (name === 'split_plan') {
    const parsed = splitPlanInput.safeParse(input);
    if (!parsed.success) {
      return {
        isError: true,
        label: 'Splitting a baseplate',
        step: { key: 'splitPlate' },
        content: fieldErrors(parsed.error.issues),
      };
    }
    const { grid } = parsed.data;
    return {
      ...runSplitPlan(parsed.data),
      label: `Splitting a ${grid.width} × ${grid.depth} baseplate`,
      step: { key: 'splitGrid', vars: { width: String(grid.width), depth: String(grid.depth) } },
    };
  }
  if (name === 'bin_size_for') {
    const parsed = binSizeForInput.safeParse(input);
    if (!parsed.success) {
      return {
        isError: true,
        label: 'Looking up bin sizes',
        step: { key: 'binSizes' },
        content: fieldErrors(parsed.error.issues),
      };
    }
    return {
      ...runBinSizeFor(parsed.data),
      label: 'Looking up bin sizes',
      step: { key: 'binSizes' },
    };
  }
  const parsed = printEstimateInput.safeParse(input);
  if (!parsed.success) {
    return {
      isError: true,
      label: 'Estimating a print',
      step: { key: 'printEstimate' },
      content: fieldErrors(parsed.error.issues),
    };
  }
  return {
    ...runPrintEstimate(parsed.data),
    label: 'Estimating a print',
    step: { key: 'printEstimate' },
  };
}
