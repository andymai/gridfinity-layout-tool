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
          '3. plan_layout, with the drawer size and one bin for each kind of thing.',
          'Then tell me what the plan holds and what went to the stash, and give me the link from plan_layout.',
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
          '2. Call split_plan with the grid and the bed.',
          'Then tell me the pieces, how many bed loads they take, and where the docs explain how the pieces join (docs_search).',
        ].join('\n')
      )
  );
}
