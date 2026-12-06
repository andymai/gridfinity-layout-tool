import type { McpServer } from '@modelcontextprotocol/server';
import { isOk, mcpPlanLayoutInput, planForSave, savedLayoutData } from '../agent/index.js';
import type { McpAccount } from './accountSource.js';
import type { AccountStore } from './accountStore.js';

export const ACCOUNT_WRITE_TOOL_NAMES = ['save_layout'] as const;

const text = (value: string) => ({ type: 'text' as const, text: value });

export function registerAccountWriteTools(
  server: McpServer,
  account: McpAccount,
  store: AccountStore,
  origin: string
): void {
  if (!account.scopes.includes('library:write')) return;

  server.registerTool(
    'save_layout',
    {
      title: 'Save a planned drawer to my account',
      description:
        "Plan a drawer as plan_layout does, then save the plan as a new layout in the signed-in maker's account. The input is the input of plan_layout. The save always makes a new layout and never changes one that the maker has. The layout shows in the app on each device where the maker is signed in, after the next sync. Call it only when the maker asked to save: call plan_layout first to show a plan. Each call makes one more layout, so do not call it again for the same plan. Returns the id of the new layout and the plan.",
      inputSchema: mcpPlanLayoutInput,
      outputSchema: savedLayoutData,
      annotations: {
        title: 'Save a planned drawer to my account',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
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
}
