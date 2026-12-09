import type { McpServer } from '@modelcontextprotocol/server';
import {
  designBinInput,
  isOk,
  mcpPlanLayoutInput,
  planForSave,
  runDesignBin,
  savedDesignData,
  savedLayoutData,
} from '../agent/index.js';
import type { McpAccount } from './accountSource.js';
import type { AccountStore } from './accountStore.js';
import { registerForScope } from './scopeGate.js';

export const ACCOUNT_WRITE_TOOL_NAMES = ['save_layout', 'save_design'] as const;

const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const text = (value: string) => ({ type: 'text' as const, text: value });

export function registerAccountWriteTools(
  server: McpServer,
  account: McpAccount,
  store: AccountStore,
  origin: string
): void {
  registerForScope(server, account.scopes, 'library:write', () =>
    saveTools(server, account, store, origin)
  );
}

function saveTools(
  server: McpServer,
  account: McpAccount,
  store: AccountStore,
  origin: string
): void {
  server.registerTool(
    'save_layout',
    {
      title: 'Save a planned drawer to my account',
      description:
        "Plan a drawer as plan_layout does, then save the plan as a new layout in the signed-in maker's account. The input is the input of plan_layout. The save always makes a new layout and never changes one that the maker has. The layout shows in the app on each device where the maker is signed in, after the next sync. Call it only when the maker asked to save: call plan_layout first to show a plan. Each call makes one more layout, so do not call it again for the same plan. Returns the id of the new layout and the plan.",
      inputSchema: mcpPlanLayoutInput,
      outputSchema: savedLayoutData,
      annotations: { ...WRITE, title: 'Save a planned drawer to my account' },
    },
    async (input) => {
      const { output, layout } = planForSave(input, { origin });
      if (layout === null || output.data === undefined) {
        return { content: [text(output.content)], isError: true };
      }
      const saved = await store.addLayout(account.userId, layout);
      if (!isOk(saved)) {
        return {
          content: [text(`The layout was not saved. ${saved.error.message}`)],
          isError: true,
        };
      }
      return {
        content: [
          text(
            `Saved "${output.data.title}" as a new layout in the account (id ${JSON.stringify(saved.value.id)}). It shows in the app after the next sync.\n${output.content}`
          ),
        ],
        structuredContent: { layoutId: saved.value.id, plan: output.data },
      };
    }
  );

  server.registerTool(
    'save_design',
    {
      title: 'Save a bin design to my account',
      description:
        "Design a bin as design_bin does, then save it as a new bin design in the signed-in maker's account. The input is the input of design_bin: to save a design from an earlier design_bin result, give its link as base with no other change. The save always makes a new design and never changes one that the maker has. The design shows in the bin designer on each device where the maker is signed in, after the next sync. Call it only when the maker asked to save: call design_bin first to show the design. Each call makes one more design, so do not call it again for the same design. The save does not stop for a finding of the checks, so tell the maker about each finding. Returns the id of the new design and the design.",
      inputSchema: designBinInput,
      outputSchema: savedDesignData,
      annotations: { ...WRITE, title: 'Save a bin design to my account' },
    },
    async (input) => {
      const run = await runDesignBin(input, { origin });
      if (run.isError || run.data === undefined || run.design === undefined) {
        return { content: [text(run.content)], isError: true };
      }
      const saved = await store.addDesign(account.userId, run.design);
      if (!isOk(saved)) {
        return {
          content: [text(`The design was not saved. ${saved.error.message}`)],
          isError: true,
        };
      }
      return {
        content: [
          text(
            `Saved ${JSON.stringify(run.data.name)} as a new bin design in the account (id ${JSON.stringify(saved.value.id)}). It shows in the bin designer after the next sync.\n${run.content}`
          ),
        ],
        structuredContent: { designId: saved.value.id, design: run.data },
      };
    }
  );
}
