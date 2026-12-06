import type { McpServer } from '@modelcontextprotocol/server';
import {
  appliedChangesData,
  isOk,
  mcpProposeChangesInput,
  prepareLayoutProposal,
} from '../agent/index.js';
import type { RefusalWords } from '../agent/index.js';
import type { AccountSource, McpAccount } from './accountSource.js';
import type { AccountStore } from './accountStore.js';
import { VERSION_LIMITS } from './versionStore.js';

export const ACCOUNT_EDIT_TOOL_NAMES = ['apply_changes'] as const;

// A change overwrites what the item was, so the hint is destructive. The server keeps a copy first.
const EDIT = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const WORDS: RefusalWords = { nothing: 'Nothing changed.', tool: 'apply_changes' };

const text = (value: string) => ({ type: 'text' as const, text: value });
const failed = (message: string) => ({ content: [text(message)], isError: true as const });

export function registerEditTools(
  server: McpServer,
  account: McpAccount,
  source: AccountSource,
  store: AccountStore
): void {
  if (!account.scopes.includes('library:edit')) return;

  server.registerTool(
    'apply_changes',
    {
      title: 'Change a saved layout',
      description: `Change a layout that the signed-in maker saved, directly: add, move, resize, change, stash or remove bins, and add layers and categories. The input is the input of propose_changes, and the tool runs the changes with the app's own rules: it refuses a set that the app would refuse, with the change and the reason, and then nothing changes. Read the layout with read_my_layout first: the ops name its bins, layers and categories by id. The change reaches each device where the maker is signed in after the next sync, and it replaces what an open app shows. The server keeps a copy of the layout from before the changes for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id. Call this tool only when the maker asked for the change. When the maker wants to see a change first, call propose_changes. Put all changes for one request in one call.`,
      inputSchema: mcpProposeChangesInput,
      outputSchema: appliedChangesData,
      annotations: { ...EDIT, title: 'Change a saved layout' },
    },
    async (input) => {
      const stored = await source.layout(account.userId, input.layoutId);
      if (stored === 'unavailable') return failed('The account is not available at this time.');
      const prepared = prepareLayoutProposal(stored, input, WORDS);
      if (!isOk(prepared) || stored === null) {
        return failed(isOk(prepared) ? 'The account has no layout with this id.' : prepared.error);
      }
      const { name, after, bins, changeSet } = prepared.value;
      const replaced = await store.replaceLayout(account.userId, stored.id, after, {
        from: stored.modifiedAt,
        name,
        by: account.client,
      });
      if (!isOk(replaced)) return failed(`The layout did not change. ${replaced.error.message}`);
      const { versionId } = replaced.value;
      return {
        content: [
          text(
            `Changed layout ${JSON.stringify(name)}: ${changeSet.ops.length} changes, which leave ${bins} bins. It shows in the app after the next sync. The server keeps the layout from before the changes as version ${versionId}.`
          ),
        ],
        structuredContent: { kind: 'layout', targetId: stored.id, name, versionId },
      };
    }
  );
}
