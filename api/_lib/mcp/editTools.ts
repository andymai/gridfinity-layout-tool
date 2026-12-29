import type { McpServer } from '@modelcontextprotocol/server';
import {
  appliedChangesData,
  deleteLayoutInput,
  describeVersion,
  folderRefs,
  formatFolderPath,
  formatVersions,
  isOk,
  err,
  listVersionsInput,
  mcpProposeChangesInput,
  moveLayoutInput,
  movedLayoutData,
  ok,
  prepareLayoutProposal,
  renameItemInput,
  restoreVersionInput,
  restoredVersionData,
  tagDesignInput,
  taggedDesignData,
  versionMoment,
  versionsData,
} from '../agent/index.js';
import type { FolderRef, RefusalWords, Result } from '../agent/index.js';
import { DESIGN_TAG_MAX_COUNT, sanitizeTags } from '../designerValidation.js';
import { logger } from '../logger.js';
import { sanitizeString } from '../sanitize.js';
import { MAX_NAME_LENGTH } from '../shared.js';
import { SHARE_CONSTRAINTS } from '../shareConstraints.js';
import type { AccountSource, McpAccount } from './accountSource.js';
import type { AccountStore, Edited, SaveError } from './accountStore.js';
import { lowBinDesignHeights } from './lowBinDesigns.js';
import { registerForScope } from './scopeGate.js';
import { toolFailure } from './toolFailure.js';
import { ITEM_WORD, VERSION_LIMITS } from './versionStore.js';

export const ACCOUNT_EDIT_TOOL_NAMES = [
  'apply_changes',
  'rename_item',
  'tag_design',
  'move_layout',
  'delete_layout',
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

const applyChangesInput = mcpProposeChangesInput.extend({
  summary: mcpProposeChangesInput.shape.summary.describe(
    "One short sentence that says what the changes do, in the maker's language. The server keeps it with the version from before the changes, and list_versions gives it."
  ),
});

const NAME_MAX = { layout: SHARE_CONSTRAINTS.NAME_MAX_LENGTH, design: MAX_NAME_LENGTH } as const;
const SYNC = 'It shows in the app after the next sync.';

const text = (value: string) => ({ type: 'text' as const, text: value });
function unchanged({ reason, message }: SaveError) {
  return toolFailure(
    reason,
    reason === 'refused' ? `${message} Nothing changed.` : `Nothing changed. ${message}`
  );
}

// The cut of a long name can end on a space, which the sync store then trims at the write.
function cleanName(name: string, max: number): string {
  return sanitizeString(sanitizeString(name, max), max);
}

function wrapped(item: unknown): Record<string, unknown> | null {
  return typeof item === 'object' && item !== null && !Array.isArray(item)
    ? (item as Record<string, unknown>)
    : null;
}

// The sync store also holds the bare settings of an old app, with no name and no tags around them.
function asDesign(design: unknown): unknown {
  const wrapper = wrapped(design);
  if (wrapper === null || 'params' in wrapper || 'kind' in wrapper) return design;
  return { name: '', params: wrapper, tags: [] };
}

export function registerEditTools(
  server: McpServer,
  account: McpAccount,
  store: AccountStore,
  source: Pick<AccountSource, 'folders' | 'layout' | 'design'>
): void {
  registerForScope(server, account.scopes, 'library:edit', () =>
    editTools(server, account, store, source)
  );
}

function editTools(
  server: McpServer,
  account: McpAccount,
  store: AccountStore,
  source: Pick<AccountSource, 'folders' | 'layout' | 'design'>
): void {
  server.registerTool(
    'apply_changes',
    {
      title: 'Change a saved layout',
      description: `Change a layout that the signed-in maker saved, directly: add, move, resize, change, stash or remove bins, add layers and categories, resize the grid, and shift the grid in a shaped drawer. A grid resize or shift sends the bins that no longer fit to the stash. setGridShift works only in a shaped drawer, one with a custom outline; a rectangle drawer refuses it. Its x and y are in mm, not grid units: a positive x moves the grid to the right and a positive y to the back, within the limits that read_my_layout gives. setHalfUnitEdge moves the half column (column left or right) or the half row (row front or back) of a grid whose width or depth ends in a half unit, as the Half-unit edge position buttons do; read_my_layout names where they are. Bins keep their x and y, so a bin that lines up with the whole cells is half a unit off after the move: move it by half a unit in the same call. setLowProfileBase turns the layout's Low-profile base on (enabled true) or off: the baseplate is lower and each bin with Gridfinity feet gains room inside at the same height, so it changes each bin of the layout. It moves no bin. setPrintBed sets the layout's print bed in mm, as its Print bed field does: give depth only for a bed that is not square. The baseplate splits to fit the bed, and the checks flag a bin that is larger than it. It moves no bin. The input is the input of propose_changes, and the tool runs the changes with the app's own rules: it refuses a set that the app would refuse, with the change and the reason, and then nothing changes. Read the layout with read_my_layout first: the ops name its bins, layers and categories by id. The change reaches each device where the maker is signed in after the next sync, and it replaces what an open app shows. The server keeps a copy of the layout from before the changes for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id. Call this tool only when the maker asked for the change. When the maker wants to see a change first, call propose_changes. Put all changes for one request in one call.`,
      inputSchema: applyChangesInput,
      outputSchema: appliedChangesData,
      annotations: { ...EDIT, title: 'Change a saved layout' },
    },
    async (input) => {
      const heights = await lowBinDesignHeights(
        source,
        account.userId,
        () => source.layout(account.userId, input.layoutId),
        input.ops
      );
      if (heights === 'unavailable') {
        return toolFailure(
          'unavailable',
          'The layout did not change. The account is not available at this time.'
        );
      }
      const replaced = await store.replaceLayout(
        account.userId,
        input.layoutId,
        account.client,
        (stored) => {
          const prepared = prepareLayoutProposal(stored, input, heights, WORDS);
          if (!isOk(prepared)) return prepared;
          const { name, after, bins, changeSet } = prepared.value;
          return ok({
            payload: after,
            name,
            note: changeSet.summary,
            report: { name, bins, changes: changeSet.ops.length },
          });
        }
      );
      if (!isOk(replaced)) {
        const { reason, message } = replaced.error;
        return toolFailure(
          reason,
          reason === 'refused' ? message : `The layout did not change. ${message}`
        );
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
    'rename_item',
    {
      title: 'Rename a saved layout or bin design',
      description: `Give a layout or a bin design that the signed-in maker saved a new name. Nothing else in the item changes. list_my_layouts and list_my_designs give the ids. The new name reaches each device where the maker is signed in after the next sync. The server keeps a version of the item from before the change for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id. Call this tool only when the maker asked for the new name.`,
      inputSchema: renameItemInput,
      outputSchema: appliedChangesData,
      annotations: { ...EDIT, title: 'Rename a saved layout or bin design' },
    },
    async (input) => {
      const { kind, id } = input;
      const word = ITEM_WORD[kind];
      const name = cleanName(input.name, NAME_MAX[kind]);
      if (name === '')
        return toolFailure('input', 'Give a name with one visible character or more.');
      const renamed = (item: unknown): Result<Edited<string>, string> => {
        const wrapper = wrapped(item);
        if (wrapper === null) return err(`The ${word} is not in a form that this tool can rename.`);
        const before = typeof wrapper.name === 'string' ? wrapper.name : '';
        if (before === name) return err(`The ${word} has this name already.`);
        return ok({ payload: { ...wrapper, name }, name: before, report: before });
      };
      const replaced =
        kind === 'layout'
          ? await store.replaceLayout(account.userId, id, account.client, (stored) =>
              renamed(stored.layout)
            )
          : await store.replaceDesign(account.userId, id, account.client, (stored) =>
              renamed(asDesign(stored.design))
            );
      if (!isOk(replaced)) return unchanged(replaced.error);
      const { versionId, report } = replaced.value;
      return {
        content: [
          text(
            `Renamed ${word} ${JSON.stringify(report)} to ${JSON.stringify(name)}. ${SYNC} The server keeps the ${word} from before the change as version ${versionId}.`
          ),
        ],
        structuredContent: { kind, targetId: id, name, versionId },
      };
    }
  );

  server.registerTool(
    'tag_design',
    {
      title: 'Change the tags of a saved bin design',
      description: `Change the tags of a bin design that the signed-in maker saved. Give add and remove to change the tags that the design has, or give tags to replace them all: an empty list removes each tag. A design has ${DESIGN_TAG_MAX_COUNT} tags at most, and a tag that differs from another only in case is the same tag. The result gives the tags before and after the call. The tags reach each device where the maker is signed in after the next sync. The server keeps a version of the design from before the change for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id. Call this tool only when the maker asked for the tags.`,
      inputSchema: tagDesignInput,
      outputSchema: taggedDesignData,
      annotations: { ...EDIT, title: 'Change the tags of a saved bin design' },
    },
    async (input) => {
      const { add, remove, tags: all } = input;
      if (all === undefined && add === undefined && remove === undefined) {
        return toolFailure('input', 'Give add, remove or tags. Nothing changed.');
      }
      if (all !== undefined && (add !== undefined || remove !== undefined)) {
        return toolFailure(
          'input',
          'Give tags, or give add and remove, not both. Nothing changed.'
        );
      }
      const replaced = await store.replaceDesign(
        account.userId,
        input.designId,
        account.client,
        (stored) => {
          const wrapper = wrapped(asDesign(stored.design));
          if (wrapper === null)
            return err('The bin design is not in a form that this tool can tag.');
          const before = sanitizeTags(wrapper.tags);
          const gone = new Set(sanitizeTags(remove).map((tag) => tag.toLowerCase()));
          const tags =
            all === undefined
              ? sanitizeTags([
                  ...before.filter((tag) => !gone.has(tag.toLowerCase())),
                  ...(add ?? []),
                ])
              : sanitizeTags(all);
          const kept = new Set(tags.map((tag) => tag.toLowerCase()));
          // The cleaner stops at the limit without a word, so a new tag past it is not there.
          if (sanitizeTags(add ?? all).some((tag) => !kept.has(tag.toLowerCase()))) {
            return err(
              `A bin design has ${DESIGN_TAG_MAX_COUNT} tags at most. Remove a tag in the same call.`
            );
          }
          if (before.length === tags.length && before.every((tag, at) => tag === tags[at])) {
            return err('The bin design has these tags already.');
          }
          const name = typeof wrapper.name === 'string' ? wrapper.name : '';
          return ok({ payload: { ...wrapper, tags }, name, report: { name, before, tags } });
        }
      );
      if (!isOk(replaced)) return unchanged(replaced.error);
      const { id, versionId, report } = replaced.value;
      const quoted = (tags: readonly string[]): string =>
        tags.length === 0 ? 'no tag' : tags.map((tag) => JSON.stringify(tag)).join(', ');
      return {
        content: [
          text(
            `Bin design ${JSON.stringify(report.name)} now has ${quoted(report.tags)}. Before, it had ${quoted(report.before)}. ${SYNC} The server keeps the bin design from before the change as version ${versionId}.`
          ),
        ],
        structuredContent: {
          kind: 'design',
          targetId: id,
          name: report.name,
          versionId,
          tags: report.tags,
        },
      };
    }
  );

  server.registerTool(
    'move_layout',
    {
      title: 'Move a saved layout to a folder',
      description: `Move one layout that the signed-in maker saved into a folder of their layout library, or to the top level with folderId null. Nothing else in the layout changes, and no folder changes. list_my_layouts gives the layout ids, and list_my_folders gives the folder ids. The move reaches each device where the maker is signed in after the next sync. The server keeps a copy of the layout from before the move for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id. Call this tool only when the maker asked for the move.`,
      inputSchema: moveLayoutInput,
      outputSchema: movedLayoutData,
      annotations: { ...EDIT, title: 'Move a saved layout to a folder' },
    },
    async ({ layoutId, folderId }) => {
      let folder: FolderRef | null = null;
      if (folderId !== null) {
        // A throw here is before the write, so the answer can say that nothing changed.
        const read = await source.folders(account.userId, [folderId]).catch((error: unknown) => {
          logger.error('MCP folder read failed', {
            tool: 'move_layout',
            error: error instanceof Error ? error.message : String(error),
          });
          return null;
        });
        if (read === null) {
          return toolFailure(
            'unavailable',
            'Nothing changed. The folders are not available at this time.'
          );
        }
        folder = folderRefs(read.stored).get(folderId) ?? null;
        if (folder === null) {
          return toolFailure(
            'gone',
            'Nothing changed. The account has no folder with this id. list_my_folders gives the ids.'
          );
        }
      }
      const moved = await store.replaceLayout(
        account.userId,
        layoutId,
        account.client,
        (stored): Result<Edited<string>, string> => {
          const wrapper = wrapped(stored.layout);
          if (wrapper === null) return err('The layout is not in a form that this tool can move.');
          const { folderId: before, ...rest } = wrapper;
          if ((typeof before === 'string' ? before : null) === folderId) {
            return err(
              folderId === null
                ? 'The layout is at the top level already.'
                : 'The layout is in this folder already.'
            );
          }
          const name = typeof wrapper.name === 'string' ? wrapper.name : '';
          return ok({
            payload: folderId === null ? rest : { ...rest, folderId },
            name,
            report: name,
          });
        }
      );
      if (!isOk(moved)) return unchanged(moved.error);
      const { id, versionId, report } = moved.value;
      const place = folder === null ? 'the top level' : `folder ${formatFolderPath(folder.path)}`;
      return {
        content: [
          text(
            `Moved layout ${JSON.stringify(report)} to ${place}. ${SYNC} The server keeps the layout from before the change as version ${versionId}.`
          ),
        ],
        structuredContent: { kind: 'layout', targetId: id, name: report, versionId, folder },
      };
    }
  );

  server.registerTool(
    'delete_layout',
    {
      title: 'Delete a saved layout',
      description: `Delete one layout that the signed-in maker saved. The layout goes from each device where the maker is signed in after the next sync, also from an app that has it open. The server keeps a version of the layout for ${VERSION_LIMITS.KEPT_DAYS} days, and the result gives its id: restore_version with that id brings the layout back. The server keeps the copies of ${VERSION_LIMITS.DELETED_KEPT} deleted items at most at one time, and the tool refuses a delete that has no room for its copy. list_my_layouts gives the ids. The tool refuses the only layout of an account. Call this tool only when the maker asked to delete this layout. When the request does not name one layout, give the maker the name of the layout and ask first.`,
      inputSchema: deleteLayoutInput,
      outputSchema: appliedChangesData,
      annotations: { ...EDIT, title: 'Delete a saved layout' },
    },
    async (input) => {
      const deleted = await store.deleteLayout(account.userId, input.layoutId, account.client);
      if (!isOk(deleted)) {
        return toolFailure(deleted.error.reason, `Nothing changed. ${deleted.error.message}`);
      }
      const { id, versionId, report } = deleted.value;
      return {
        content: [
          text(
            `Deleted layout ${JSON.stringify(report.name)}. It goes from the app after the next sync. The server keeps the layout as version ${versionId} for ${VERSION_LIMITS.KEPT_DAYS} days, and restore_version with that id brings it back.`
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
      description: `List the versions that the server keeps of the signed-in maker's layouts and bin designs, newest first. A version is a copy of an item from before an assistant wrote to it: the list gives its id, the item, the moment, the assistant, and the summary that the assistant gave with a change. The account keeps ${VERSION_LIMITS.KEPT} versions at most, each for ${VERSION_LIMITS.KEPT_DAYS} days. Give targetId for the versions of one item. To put an item back as a version has it, call restore_version.`,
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
      if (kept === null)
        return toolFailure('unavailable', 'The account is not available at this time.');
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
      title: 'Restore a kept version',
      description: `Put a layout or a bin design that the signed-in maker saved back as one kept version has it. list_versions gives the ids. For a layout, the restore replaces the whole layout: each change after that version goes, also a change that the maker made in the app. For a bin design, the restore puts back the name and the tags, and the tool refuses when the settings of the design changed after the version. The server keeps a version of the item from before the restore, and the result gives its id, so a second restore puts the item back as it is now. For an item that is deleted, the restore brings the whole item back as the version has it, and the server keeps no version, because no item was there. The restore reaches each device where the maker is signed in after the next sync. Call this tool only when the maker asked to put the item back.`,
      inputSchema: restoreVersionInput,
      outputSchema: restoredVersionData,
      annotations: { ...EDIT, title: 'Restore a kept version' },
    },
    async (input) => {
      const restored = await store.restoreVersion(account.userId, input.versionId, account.client);
      if (!isOk(restored)) return unchanged(restored.error);
      const { id, versionId, report } = restored.value;
      const word = ITEM_WORD[report.kind];
      const from = `version ${report.from.id}, which is the ${word} from before ${versionMoment(report.from.createdAt)}`;
      return {
        content: [
          text(
            versionId === undefined
              ? `Brought back deleted ${word} ${JSON.stringify(report.name)} from ${from}. ${SYNC}`
              : `Restored ${word} ${JSON.stringify(report.name)} to ${from}. ${SYNC} The server keeps the ${word} from before the restore as version ${versionId}.`
          ),
        ],
        structuredContent: {
          kind: report.kind,
          targetId: id,
          name: report.name,
          ...(versionId === undefined ? {} : { versionId }),
        },
      };
    }
  );
}
