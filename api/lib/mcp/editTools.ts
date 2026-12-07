import type { McpServer } from '@modelcontextprotocol/server';
import {
  appliedChangesData,
  describeVersion,
  formatVersions,
  isOk,
  listVersionsInput,
  mcpProposeChangesInput,
  ok,
  prepareLayoutProposal,
  restoreVersionInput,
  versionMoment,
  versionsData,
} from '../agent/index.js';
import type { RefusalWords } from '../agent/index.js';
import type { McpAccount } from './accountSource.js';
import type { AccountStore } from './accountStore.js';
import { VERSION_LIMITS } from './versionStore.js';

export const ACCOUNT_EDIT_TOOL_NAMES = [
  'apply_changes',
  'list_versions',
  'restore_version',
] as const;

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
      const replaced = await store.replaceLayout(
        account.userId,
        input.layoutId,
        account.client,
        (stored) => {
          const prepared = prepareLayoutProposal(stored, input, WORDS);
          if (!isOk(prepared)) return prepared;
          const { name, after, bins, changeSet } = prepared.value;
          return ok({
            payload: after,
            name,
            report: { name, bins, changes: changeSet.ops.length },
          });
        }
      );
      if (!isOk(replaced)) {
        const { reason, message } = replaced.error;
        return failed(reason === 'refused' ? message : `The layout did not change. ${message}`);
      }
      const { id, versionId, report } = replaced.value;
      return {
        content: [
          text(
            `Changed layout ${JSON.stringify(report.name)}: ${report.changes} changes, which leave ${report.bins} bins. It shows in the app after the next sync. The server keeps the layout from before the changes as version ${versionId}.`
          ),
        ],
        structuredContent: { kind: 'layout', targetId: id, name: report.name, versionId },
      };
    }
  );

  server.registerTool(
    'list_versions',
    {
      title: 'List the kept versions',
      description: `List the versions that the server keeps of the signed-in maker's layouts, newest first. A version is a copy of a layout from before an assistant wrote to it: the list gives its id, the layout, the moment, and the assistant. The account keeps ${VERSION_LIMITS.KEPT} versions at most, each for ${VERSION_LIMITS.KEPT_DAYS} days. Give targetId for the versions of one layout. To put a layout back as a version has it, call restore_version.`,
      inputSchema: listVersionsInput,
      outputSchema: versionsData,
      annotations: {
        ...EDIT,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        title: 'List the kept versions',
      },
    },
    async (input) => {
      const kept = await store.keptVersions(account.userId);
      if (kept === null) return failed('The account is not available at this time.');
      const data = {
        versions: kept
          .filter((one) => input.targetId === undefined || one.itemId === input.targetId)
          .map(describeVersion),
        keptMax: VERSION_LIMITS.KEPT,
        keptDays: VERSION_LIMITS.KEPT_DAYS,
      };
      const none =
        input.targetId !== undefined && data.versions.length === 0
          ? 'The account keeps no version of an item with this id.'
          : null;
      return { content: [text(none ?? formatVersions(data))], structuredContent: data };
    }
  );

  server.registerTool(
    'restore_version',
    {
      title: 'Restore a kept version of a layout',
      description: `Put a layout that the signed-in maker saved back as one kept version has it. list_versions gives the ids. The restore replaces the whole layout: each change after that version goes, also a change that the maker made in the app. The server keeps a version of the layout from before the restore, and the result gives its id, so a second restore puts the layout back as it is now. The restore reaches each device where the maker is signed in after the next sync. Call this tool only when the maker asked to put the layout back.`,
      inputSchema: restoreVersionInput,
      outputSchema: appliedChangesData,
      annotations: { ...EDIT, title: 'Restore a kept version of a layout' },
    },
    async (input) => {
      const restored = await store.restoreVersion(account.userId, input.versionId, account.client);
      if (!isOk(restored)) {
        const { reason, message } = restored.error;
        return failed(
          reason === 'refused'
            ? `${message} Nothing changed.`
            : `The layout did not change. ${message}`
        );
      }
      const { id, versionId, report } = restored.value;
      return {
        content: [
          text(
            `Restored layout ${JSON.stringify(report.name)} to version ${report.from.id}, which is the layout from before ${versionMoment(report.from.createdAt)}. It shows in the app after the next sync. The server keeps the layout from before the restore as version ${versionId}.`
          ),
        ],
        structuredContent: { kind: report.kind, targetId: id, name: report.name, versionId },
      };
    }
  );
}
