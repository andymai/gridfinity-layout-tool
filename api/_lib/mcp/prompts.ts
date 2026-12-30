import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';

const user = (value: string) => ({
  messages: [{ role: 'user' as const, content: { type: 'text' as const, text: value } }],
});

/**
 * Prompts are the jobs that a maker starts from a client's menu. Each one
 * names the tools in order, so the numbers come from the app's code.
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'plan_drawer',
    {
      title: 'Plan a drawer',
      description:
        'Plan Gridfinity bins for one drawer: the grid that fits, a bin for each kind of thing, and a link that opens the plan in the app.',
      argsSchema: z.object({
        drawer: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('The inside size of the drawer, such as "400 x 300 x 80 mm".'),
        contents: z.string().trim().max(1000).optional().describe('What the drawer holds.'),
      }),
    },
    ({ drawer, contents }) =>
      user(
        [
          `Plan Gridfinity bins for my drawer. Its inside size is ${drawer}.`,
          contents
            ? `It holds: ${contents}.`
            : 'Ask me what the drawer holds before you plan the bins.',
          'Use the Gridfinity Layout Tool tools in this order:',
          '1. drawer_fit, for the grid and the tallest bins. When I gave a height, keep each bin at or under the tallest height that drawer_fit names.',
          '2. bin_size_for, for the size that makers often give each kind of thing. Check each size against the thing.',
          '3. docs_read, for the page "Choose a bin for your things" (/concepts/choose-a-bin). Take the height and the stacking lip from it, also where bin_size_for gives another height.',
          '4. plan_layout, with the drawer size and one bin for each kind of thing. Set stackingLip false on a bin that the page gives no lip. When I gave my printer or its bed size, give the bed too.',
          'Then tell me what the plan holds, what went to the stash and what is larger than the print bed, and give me the link from plan_layout.',
        ].join('\n')
      )
  );

  server.registerPrompt(
    'split_baseplate',
    {
      title: 'Split a baseplate',
      description:
        'Find how a baseplate splits into pieces that fit a print bed, and how many bed loads it takes.',
      argsSchema: z.object({
        grid: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('The grid in units, such as "9 x 7", or the drawer size.'),
        bed: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('The print bed size, such as "256 mm" or "220 x 220 mm".'),
      }),
    },
    ({ grid, bed }) =>
      user(
        [
          `Split a Gridfinity baseplate for my print bed. The grid of the baseplate, or the size of the drawer, is ${grid}. The bed is ${bed}.`,
          'Use the Gridfinity Layout Tool tools:',
          '1. When that is a drawer size in mm or inches and not a grid in units, call drawer_fit first for the grid.',
          '2. For a plate with no magnets or connectors, call split_plan with the grid and the bed, and with the padding in paddingMm when the plate has any.',
          '3. When I want a plate that fills a measured drawer, magnets or connectors, or a link that opens the plate in the app, call baseplate_setup in its place, with the drawer or the grid, the bed and the settings. It gives the split too.',
          'Then tell me the pieces, how many bed loads they take, and where the docs explain how the pieces join (docs_search).',
        ].join('\n')
      )
  );

  server.registerPrompt(
    'design_a_bin',
    {
      title: 'Design a bin',
      description:
        'Design one custom Gridfinity bin for the things that it holds, and get a link that opens it in the bin designer.',
      argsSchema: z.object({
        holds: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .describe('What the bin holds, with sizes where you know them.'),
        size: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe('The size that the bin must have, such as "3 x 2 units, 4 units tall".'),
      }),
    },
    ({ holds, size }) =>
      user(
        [
          `Design a Gridfinity bin for these things: ${holds}.`,
          size
            ? `The bin must be this size: ${size}.`
            : 'Ask me for the size of the things when you need it to choose the bin size.',
          'Use the Gridfinity Layout Tool tools:',
          '1. bin_size_for, for the size that makers often give such things. Check it against the things.',
          '2. design_bin, with a name and the settings: the width, depth and height first, then compartments, a label or a scoop where they help.',
          '3. For a set of combination wrenches or hex keys, give design_bin a toolSet with the sizes. The bin then grows to hold them.',
          '4. When design_bin refuses a setting, read the reason, correct the setting and call it again.',
          'Then tell me the size in mm and what you set, and give me the link from design_bin.',
        ].join('\n')
      )
  );
}
