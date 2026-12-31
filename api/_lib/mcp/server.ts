import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import {
  baseplateSetupData,
  baseplateSetupInput,
  binSizeForData,
  binSizeForInput,
  checkLayoutData,
  checkLayoutInput,
  designBinData,
  designBinInput,
  designBinsData,
  designBinsInput,
  drawerFitData,
  drawerFitInput,
  planDrawersData,
  planDrawersInput,
  planLayoutData,
  planMapSvg,
  printEstimateData,
  printEstimateInput,
  mcpPlanLayoutInput,
  PARTS_BIN_TEXT,
  runBaseplateSetup,
  runBinSizeFor,
  runCheckLayout,
  runDesignBin,
  runDesignBins,
  runDrawerFit,
  runPlanDrawers,
  runPlanLayout,
  runPrintEstimate,
  runSplitPlan,
  splitPlanData,
  splitPlanInput,
} from '../agent/index.js';
import type { ToolOutput } from '../agent/index.js';
import { docsSource } from '../docsAsk/source.js';
import { registerDocs } from './docs.js';
import type { DocsLoader } from './docs.js';
import { BIN_APP_META, BIN_APP_URI, registerBinApp } from './binApp.js';
import { PLAN_APP_META, PLAN_APP_URI, registerPlanApp } from './planApp.js';
import { svgPng } from './planImage.js';
import { printFileLink } from './printFiles.js';
import { photoScansOn, registerPhotoScanTools, scanPhotos } from './photoScans.js';
import { registerPrompts } from './prompts.js';
import { toolFailure } from './toolFailure.js';
import { guardTools } from './toolGuard.js';

export const MCP_TOOL_NAMES: ReadonlySet<string> = new Set([
  'drawer_fit',
  'plan_layout',
  'plan_drawers',
  'check_layout',
  'split_plan',
  'baseplate_setup',
  'bin_size_for',
  'print_estimate',
  'design_bin',
  'design_bins',
  'docs_search',
  'docs_read',
]);

// Every tool computes from its input with the app's own code and keeps nothing.
const COMPUTE = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

// The lists are the same for every caller and change only with a deployment,
// so a client can keep them and skip the request.
const LIST_CACHE = { ttlMs: 60 * 60 * 1000, cacheScope: 'public' } as const;

const SERVER_INSTRUCTIONS =
  "Tools that plan Gridfinity drawer organizers with the Gridfinity Layout Tool's own code (https://gridfinitylayouttool.com). The planning tools keep nothing: a plan comes back with a link that opens it in the app. Measure a drawer with drawer_fit, size bins from what they hold (bin_size_for gives common sizes), then plan_layout. Before you pick a height or a stacking lip, read the page 'Choose a bin for your things' with docs_read (/concepts/choose-a-bin). Where it differs from bin_size_for on the height or the lip, follow the page. To plan a bin with no stacking lip, set stackingLip false on it. baseplate_setup sets up the baseplate for a drawer and a print bed, and gives a link that opens it on the baseplate page. design_bin designs one custom bin and gives a link that opens it in the bin designer. The Agent Skill at https://raw.githubusercontent.com/andymai/gridfinity-layout-tool/main/skills/gridfinity-layout-tool/SKILL.md gives the whole workflow. Present bin sizes as a starting point, and size a bin from the item when its label has no common size. Change a design that has a finding with the severity problem, and tell the person about a warning. For how the app works, search the docs with docs_search and read a page with docs_read. The docs are at https://gridfinitylayouttool.com/docs.";

// A drawer link opens whole units only, so a drawer under one grid unit opens
// through a plan instead.
const HALF_ONLY_HINT =
  'To plan this drawer in the app, call plan_layout with it and halfGrid: true.';

const SCAN_POCKETS =
  ' For the outline of a tool from a photo scan, a new pocket of shape path takes trace, the id that read_photo_scan gives, in place of points or d.';

const text = (value: string) => ({ type: 'text' as const, text: value });

function refusal(output: ToolOutput) {
  return toolFailure('input', output.content);
}

function asResult<Data>(output: ToolOutput<Data>, extra = '') {
  if (output.isError || output.data === undefined) return refusal(output);
  return { content: [text(`${output.content}${extra}`)], structuredContent: output.data };
}

// Each request builds its own server, so no list changes while a client is
// connected. With `true` here (the SDK default) a client opens a
// subscriptions/listen stream, and that stream holds the function open until
// the platform ends it.
const STATIC_LISTS = {
  tools: { listChanged: false },
  resources: { listChanged: false },
  prompts: { listChanged: false },
} as const;

export function createMcpServer(
  origin: string,
  version: string,
  docs: DocsLoader = docsSource,
  // The lists of a signed-in caller depend on its scopes, so no shared cache can keep them.
  listsPerCaller = false,
  callerInstructions = '',
  localPrintFiles?: typeof printFileLink
): McpServer {
  const server = new McpServer(
    { name: 'gridfinity-layout-tool', title: 'Gridfinity Layout Tool', version },
    {
      instructions: callerInstructions
        ? `${SERVER_INSTRUCTIONS} ${callerInstructions}`
        : SERVER_INSTRUCTIONS,
      capabilities: STATIC_LISTS,
      ...(listsPerCaller
        ? {}
        : {
            cacheHints: {
              'tools/list': LIST_CACHE,
              'resources/list': LIST_CACHE,
              'prompts/list': LIST_CACHE,
              'server/discover': LIST_CACHE,
            },
          }),
    }
  );
  guardTools(server);
  const local = localPrintFiles !== undefined;
  const scans = !local && photoScansOn();
  const makesFiles = local ? { ...COMPUTE, readOnlyHint: false, idempotentHint: false } : COMPUTE;
  const fileUri = (link: string): string => (local ? pathToFileURL(link).href : link);
  const fileVerb = local ? 'Open' : 'Download';
  const context = {
    origin,
    printFileLink: localPrintFiles ?? printFileLink,
    printFilesOnDisk: local,
    ...(scans ? { scanPhotos } : {}),
  };

  server.registerTool(
    'drawer_fit',
    {
      title: 'Fit a drawer',
      description:
        "Run the Layout Tool's drawer calculator. Give the inside width and depth of a drawer, and its height when known. Returns the grid of 42 mm units that fits, a tighter half-unit grid when one fits, the spare room, the tallest bins for stacks of 1, 2 and 3, and, when a whole-unit grid fits, a link that opens the layout editor at that size.",
      inputSchema: drawerFitInput,
      outputSchema: drawerFitData,
      annotations: { ...COMPUTE, title: 'Fit a drawer' },
    },
    (input) => {
      const run = runDrawerFit(input, context);
      return asResult(
        run,
        run.drawerLink === null
          ? `\n${HALF_ONLY_HINT}`
          : `\nPlan this drawer in the app: ${run.drawerLink}`
      );
    }
  );

  server.registerTool(
    'plan_layout',
    {
      title: 'Plan a drawer',
      description:
        "Plan a whole drawer with the Layout Tool's placement code. Give the measured drawer, or a grid size when there is no measurement, and a bin for each kind of thing to store, in grid units of 42 mm and height units of 7 mm. Give bins categories, and a use when the person says how often they take from a bin. The app fits the grid and gives each category one block of straight rows where it fits. Categories with more occasional than everyday bins go behind the others where they can. Inside a block, an occasional bin never goes in front of an everyday bin, and short bins go toward the front where the rows allow. The app keeps the free space together where it can, and can set an occasional bin beside an everyday one to do so. If the blocks leave out more bins than placing the largest bins first does, the app places the largest bins first. It puts a bin on layer 2 or higher only where bins below carry it and its stack stays under the drawer height, and sends bins that do not fit to the stash with the reason. Give the print bed when you know the printer. Returns what it placed and stashed, the height of the tallest stack against the drawer height, the free space, each category that needed more than one block, the bins that are larger than the print bed, a picture of the plan from above when the plan has a bin, and a link that opens the plan in the app. The tool does not check a bin size against the things that the bin holds.",
      inputSchema: mcpPlanLayoutInput,
      outputSchema: planLayoutData,
      annotations: { ...COMPUTE, title: 'Plan a drawer' },
      _meta: { ui: { resourceUri: PLAN_APP_URI } },
    },
    async (input) => {
      const run = runPlanLayout(input, context);
      if (run.isError || run.plan === null || run.data === undefined) return refusal(run);
      const map = run.plan.bins.length > 0 ? planMapSvg(run.plan) : null;
      const picture = map === null ? null : await svgPng(map.svg, map.width);
      return {
        content: [
          text(run.content),
          ...(picture === null
            ? []
            : [{ type: 'image' as const, data: picture, mimeType: 'image/png' }]),
          {
            type: 'resource_link' as const,
            uri: run.plan.link,
            name: run.plan.title,
            title: `Open “${run.plan.title}” in the Gridfinity Layout Tool`,
            mimeType: 'text/html',
          },
        ],
        structuredContent: run.data,
        ...(map === null ? {} : { _meta: { [PLAN_APP_META]: map } }),
      };
    }
  );
  registerPlanApp(server);

  server.registerTool(
    'plan_drawers',
    {
      title: 'Plan several drawers',
      description:
        "Plan a cabinet or a tool trolley: share bins between up to 8 drawers, then plan each drawer with the Layout Tool's placement code. Give the drawers, the top one first, each with its measured size or grid and its height, and one list of bins in grid units of 42 mm and height units of 7 mm. A bin goes only to a drawer that is high enough and whose floor takes it. A bin that names a drawer goes there. A category goes whole into the first drawer with the floor area for it, and the categories with more everyday than occasional bins go first, so they end in the top drawers. A category that no drawer holds whole goes bin by bin, the largest first. When a drawer cannot place a bin, the tool tries the other drawers. Each bin goes on the bottom layer. Returns the bins of each drawer with their places, the bins that found no place or no drawer with the reason, each category that is in more than one drawer, a picture of each drawer that has a bin, and one link for each drawer that opens its plan in the app. The tool does not check a bin size against the things that the bin holds.",
      inputSchema: planDrawersInput,
      outputSchema: planDrawersData,
      annotations: { ...COMPUTE, title: 'Plan several drawers' },
    },
    async (input) => {
      const run = runPlanDrawers(input, context);
      if (run.isError || run.data === undefined) return refusal(run);
      const pictures = await Promise.all(
        run.maps.map(async ({ map }) => {
          const drawn = planMapSvg(map);
          return svgPng(drawn.svg, drawn.width);
        })
      );
      return {
        content: [
          text(run.content),
          ...pictures.flatMap((picture) =>
            picture === null
              ? []
              : [{ type: 'image' as const, data: picture, mimeType: 'image/png' }]
          ),
          ...run.data.drawers.map((drawer) => ({
            type: 'resource_link' as const,
            uri: drawer.link,
            name: drawer.title,
            title: `Open “${drawer.title}” in the Gridfinity Layout Tool`,
            mimeType: 'text/html',
          })),
        ],
        structuredContent: run.data,
      };
    }
  );

  server.registerTool(
    'check_layout',
    {
      title: 'Check a layout file',
      description:
        "Check a whole layout file with the Layout Tool's import rules and placement checks. Use it for a layout that plan_layout cannot make: bins at places that you choose, a stash, bin notes or bin designs. Give the file as Export Layout of the app writes it. The app refuses a file with a bin that overlaps another bin on its layer, sits off the drawer or is taller than the drawer, and the tool then lists each error. For a file that the app takes, the tool returns what the placement checks found, such as a stack that is taller than the drawer, a picture of the layers from above when a layer has a bin, and a link that opens the layout in the app as a preview. The app keeps the layout only when the person saves it. The tool does not check a bin size against the things that the bin holds, and it does not check a bin design.",
      inputSchema: checkLayoutInput,
      outputSchema: checkLayoutData,
      annotations: { ...makesFiles, title: 'Check a layout file' },
    },
    async (input) => {
      const run = await runCheckLayout(input, context);
      if (run.isError || run.data === undefined) return refusal(run);
      const map = run.map === null ? null : planMapSvg(run.map);
      const picture = map === null ? null : await svgPng(map.svg, map.width);
      return {
        content: [
          text(run.content),
          ...(picture === null
            ? []
            : [{ type: 'image' as const, data: picture, mimeType: 'image/png' }]),
          {
            type: 'resource_link' as const,
            uri: run.data.link,
            name: run.data.title,
            title: `Open “${run.data.title}” in the Gridfinity Layout Tool`,
            mimeType: 'text/html',
          },
          ...(run.data.fileLink === undefined
            ? []
            : [
                {
                  type: 'resource_link' as const,
                  uri: fileUri(run.data.fileLink),
                  name: `${run.data.title}.zip`,
                  title: `${fileVerb} the print files of “${run.data.title}”`,
                  mimeType: 'application/zip',
                },
              ]),
        ],
        structuredContent: run.data,
      };
    }
  );

  server.registerTool(
    'split_plan',
    {
      title: 'Split a baseplate',
      description:
        "Split a baseplate for a print bed with the baseplate generator's own planner. Give the grid in units and the bed size, and the padding in paddingMm when the plate has any, because padding can change the split. Returns whether the plate, with no magnets or connectors, prints in one piece, or its pieces, columns, rows and bed loads.",
      inputSchema: splitPlanInput,
      outputSchema: splitPlanData,
      annotations: { ...COMPUTE, title: 'Split a baseplate' },
    },
    (input) => asResult(runSplitPlan(input))
  );

  server.registerTool(
    'baseplate_setup',
    {
      title: 'Set up a baseplate',
      description:
        "Set up the baseplate for a drawer or a grid with the baseplate generator's own code. Give the measured drawer or the grid, the print bed, and the settings to change, each as a path and a value. A measured drawer gets the most whole units that fit, and the spare room becomes padding. Common settings: magnetHoles, the four paddings in mm (paddingLeft, paddingRight, paddingFront, paddingBack), connectorNubs for connectors between the pieces with connectorStyle, overTile to fill the padding with grid, solidFloor and screwHoles. The result lists every setting that the plate stores, and BaseplateParams in the layout JSON Schema resource names all of them. The app refuses a value that it cannot make, and names the setting. Returns the plate size, whether the plate is larger than the drawer, the split for the bed, the settings that moved, and a link that opens the setup on the baseplate page as a new layout.",
      inputSchema: baseplateSetupInput,
      outputSchema: baseplateSetupData,
      annotations: { ...makesFiles, title: 'Set up a baseplate' },
    },
    async (input) => {
      const run = await runBaseplateSetup(input, context);
      if (run.isError || run.data === undefined) return refusal(run);
      return {
        content: [
          text(run.content),
          {
            type: 'resource_link' as const,
            uri: run.data.link,
            name: run.data.name,
            title: `Open “${run.data.name}” in the Gridfinity Layout Tool`,
            mimeType: 'text/html',
          },
          ...(run.data.fileLink === undefined
            ? []
            : [
                {
                  type: 'resource_link' as const,
                  uri: fileUri(run.data.fileLink),
                  name: run.data.name,
                  title: `${fileVerb} the print file of “${run.data.name}”`,
                },
              ]),
        ],
        structuredContent: run.data,
      };
    }
  );

  server.registerTool(
    'bin_size_for',
    {
      title: 'Common bin sizes',
      description:
        'Look up the bin size that makers most often gave bins with each label in the Layout Tool, such as "M3 screws". It is a habit, not a fact about the item, and some labels have no common size.',
      inputSchema: binSizeForInput,
      outputSchema: binSizeForData,
      annotations: { ...COMPUTE, title: 'Common bin sizes' },
    },
    (input) => asResult(runBinSizeFor(input))
  );

  server.registerTool(
    'print_estimate',
    {
      title: 'Estimate a print',
      description:
        "Estimate filament, print time and filament cost for standard bins with the bin designer's own estimate. Give each bin's size in grid units and height units, and a count. The baseplate is not included.",
      inputSchema: printEstimateInput,
      outputSchema: printEstimateData,
      annotations: { ...COMPUTE, title: 'Estimate a print' },
    },
    (input) => asResult(runPrintEstimate(input))
  );

  server.registerTool(
    'design_bin',
    {
      title: 'Design a bin',
      description: `Design one custom Gridfinity bin with the bin designer's own rules. Give a name and the settings to change, each as a path and a value. The changes apply to the designer's default bin (2 x 2 grid units, 3 height units, one compartment), or to an earlier design when you give its link as base. Common settings: width and depth in grid units of 42 mm, height in height units of 7 mm, compartments.cols and compartments.rows, label.enabled, scoop.enabled and base.stackingLip. ${PARTS_BIN_TEXT} The result lists every setting with its value, and the bin design JSON Schema resource names all of them. For a set of combination wrenches or hex keys, give toolSet with the family, the units and the sizes: the bin becomes solid and grows to hold a shaped pocket for each size. For your own pockets in a solid bin, give pockets: each new pocket with a shape, a place and a size in mm, or with its own outline as points or SVG path data, a change or a removal by pocket id, or one of the cutout editor's arrange tools. The result then lists the pockets with their ids. The designer refuses a value that it cannot make, and names the setting and the settings beside it. Give the print bed when you know the printer. Returns the size in mm, the settings that moved, the settings with no cutouts, the findings of the designer's checks on the print bed, a drawing of the bin from the top and from the front, and a link that opens the whole design in the bin designer as a new design. The drawing comes from the settings and not from the 3D model, so it leaves out wall features, the lean and the taper of a wall or a divider, a lid, and the shape of the feet and the lip. A finding with the severity problem stops a good print. A warning, such as a bin that prints in pieces, does not.${scans ? SCAN_POCKETS : ''}`,
      inputSchema: designBinInput,
      outputSchema: designBinData,
      annotations: { ...makesFiles, title: 'Design a bin' },
      _meta: { ui: { resourceUri: BIN_APP_URI } },
    },
    async (input) => {
      const run = await runDesignBin(input, context);
      if (run.isError || run.data === undefined) return refusal(run);
      const drawing =
        run.drawing === undefined ? null : await svgPng(run.drawing.svg, run.drawing.width);
      return {
        content: [
          text(run.content),
          ...(drawing === null
            ? []
            : [{ type: 'image' as const, data: drawing, mimeType: 'image/png' }]),
          {
            type: 'resource_link' as const,
            uri: run.data.link,
            name: run.data.name,
            title: `Open “${run.data.name}” in the Gridfinity Layout Tool`,
            mimeType: 'text/html',
          },
          ...(run.data.fileLink === undefined
            ? []
            : [
                {
                  type: 'resource_link' as const,
                  uri: fileUri(run.data.fileLink),
                  name: run.data.name,
                  title: `${fileVerb} the print file of “${run.data.name}”`,
                },
              ]),
        ],
        structuredContent: run.data,
        ...(run.drawing === undefined ? {} : { _meta: { [BIN_APP_META]: run.drawing } }),
      };
    }
  );
  registerBinApp(server);

  server.registerTool(
    'design_bins',
    {
      title: 'Design several bins',
      description:
        'Design up to 8 custom Gridfinity bins in one call, such as the trays of one drawer. Each design is an input of design_bin, with its name, its settings, its pockets and its base, and gets the result that design_bin gives it. No design reads another design of the call. When the tool refuses a design, it gives the reason for that design and still makes the others. Returns one result for each design in the order of the call, with a drawing and a link for each design that it made.',
      inputSchema: designBinsInput,
      outputSchema: designBinsData,
      annotations: { ...makesFiles, title: 'Design several bins' },
    },
    async (input) => {
      const run = await runDesignBins(input, context);
      if (run.isError || run.data === undefined) return refusal(run);
      const drawings: (string | null)[] = [];
      for (const drawing of run.drawings) drawings.push(await svgPng(drawing.svg, drawing.width));
      return {
        content: [
          text(run.content),
          ...drawings.flatMap((drawing) =>
            drawing === null
              ? []
              : [{ type: 'image' as const, data: drawing, mimeType: 'image/png' }]
          ),
          ...run.data.results.flatMap(({ design }) =>
            design === null
              ? []
              : [
                  {
                    type: 'resource_link' as const,
                    uri: design.link,
                    name: design.name,
                    title: `Open “${design.name}” in the Gridfinity Layout Tool`,
                    mimeType: 'text/html',
                  },
                ]
          ),
        ],
        structuredContent: run.data,
      };
    }
  );

  if (scans) registerPhotoScanTools(server, origin);
  registerDocs(server, origin, docs);
  registerPrompts(server);

  return server;
}
