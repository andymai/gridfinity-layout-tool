import type { McpServer } from '@modelcontextprotocol/server';
import {
  SAVE_CUTOUTS_DESCRIPTION,
  cutoutsForLibrary,
  designBinInput,
  isOk,
  linkSavedDesigns,
  mcpPlanLayoutInput,
  planForSave,
  runDesignBin,
  saveCutoutsInput,
  savedCutoutsData,
  savedDesignData,
  savedLayoutData,
} from '../agent/index.js';
import type { NoLipDesign } from '../agent/index.js';
import { cutoutLibrarySyncEnabled } from '../cutoutLibraryValidation.js';
import type { McpAccount } from './accountSource.js';
import type { AccountStore, SaveResult } from './accountStore.js';
import { logger } from '../logger.js';
import { photoScansOn, scanPhotos } from './photoScans.js';
import { registerForScope } from './scopeGate.js';
import { toolFailure } from './toolFailure.js';

export const ACCOUNT_WRITE_TOOL_NAMES = ['save_layout', 'save_design'] as const;
export const CUTOUT_SAVE_TOOL_NAMES = ['save_cutouts'] as const;

/** A library save is how a scanned tool reaches other bins, so it ships with the scan tools. */
export const cutoutSavesOn = (): boolean => photoScansOn() && cutoutLibrarySyncEnabled();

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
  registerForScope(server, account.scopes, 'library:write', () => {
    saveTools(server, account, store, origin);
    if (cutoutSavesOn()) saveCutoutsTool(server, account, store);
  });
}

// Each design is one write, and the layout must still fit in the account's writes of the minute.
const NO_LIP_DESIGNS_MAX = 20;

interface SavedNoLip {
  readonly designs: { readonly designId: string; readonly name: string; readonly bins: string[] }[];
  readonly links: ReadonlyMap<string, string>;
  /** The labels of the bins with no design, by the reason. */
  readonly failed: ReadonlyMap<string, readonly string[]>;
}

const named = (designs: SavedNoLip['designs']): string =>
  designs.map(({ designId, name }) => `${name} (id ${JSON.stringify(designId)})`).join('; ');

async function saveNoLipDesigns(
  store: AccountStore,
  userId: string,
  wanted: readonly NoLipDesign[]
): Promise<SavedNoLip> {
  const designs: SavedNoLip['designs'] = [];
  const links = new Map<string, string>();
  const failed = new Map<string, string[]>();
  let full: string | null = null;
  for (const [index, { name, params, binIds, labels }] of wanted.entries()) {
    let refusal: string | null =
      full ??
      (index >= NO_LIP_DESIGNS_MAX
        ? `One save makes at most ${NO_LIP_DESIGNS_MAX} designs.`
        : null);
    if (refusal === null) {
      try {
        const saved = await store.addDesign(userId, { name, params });
        if (isOk(saved)) {
          designs.push({ designId: saved.value.id, name, bins: [...labels] });
          for (const id of binIds) links.set(id, saved.value.id);
          continue;
        }
        refusal = saved.error.message;
        if (saved.error.reason !== 'invalid') full = refusal;
      } catch (error) {
        logger.warn('MCP no-lip design not saved', {
          error: error instanceof Error ? error.message : String(error),
        });
        refusal = 'The account storage failed, so a design with no link may be in the account.';
      }
    }
    failed.set(refusal, [...(failed.get(refusal) ?? []), ...labels]);
  }
  return { designs, links, failed };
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
        "Plan a drawer as plan_layout does, then save the plan as a new layout in the signed-in maker's account. The input is the input of plan_layout. For the bins with stackingLip false, the save first makes one new bin design with no stacking lip for each size, and links the bins to it. The save always makes a new layout and never changes one that the maker has. The layout shows in the app on each device where the maker is signed in, after the next sync. Call it only when the maker asked to save: call plan_layout first to show a plan. Each call makes one more layout, so do not call it again for the same plan. Returns the id of the new layout, the new designs, the bins that kept the default lip, and the plan.",
      inputSchema: mcpPlanLayoutInput,
      outputSchema: savedLayoutData,
      annotations: { ...WRITE, title: 'Save a planned drawer to my account' },
    },
    async (input) => {
      const { output, layout, noLip, noLipStashed } = planForSave(input, { origin });
      if (layout === null || output.data === undefined) {
        return toolFailure('input', output.content);
      }
      const made = await saveNoLipDesigns(store, account.userId, noLip);
      const orphans =
        made.designs.length === 0
          ? ''
          : ` These new bin designs are in the account already: ${named(made.designs)}. Tell the maker, because one more save makes them again.`;
      let saved: SaveResult;
      try {
        saved = await store.addLayout(account.userId, linkSavedDesigns(layout, made.links));
      } catch (error) {
        if (orphans === '') throw error;
        logger.warn('MCP layout save threw after its designs saved', {
          error: error instanceof Error ? error.message : String(error),
        });
        return toolFailure(
          'unavailable',
          `The account storage failed during the save, so it is not known if the layout was saved. Ask the maker to look for it in the app before you save again.${orphans}`
        );
      }
      if (!isOk(saved)) {
        return toolFailure(
          saved.error.reason,
          `The layout was not saved. ${saved.error.message}${orphans}`
        );
      }
      const lines = [
        ...(made.designs.length === 0
          ? []
          : [
              `New bin designs with no stacking lip, linked to their bins: ${named(made.designs)}.`,
            ]),
        ...[...made.failed].map(
          ([reason, labels]) =>
            `These bins are plain bins with the default stacking lip, because their design did not save: ${labels.join(', ')}. ${reason} Tell the maker.`
        ),
        ...(noLipStashed.length === 0
          ? []
          : [
              `These bins are in the stash, so they have no design and keep the default stacking lip: ${noLipStashed.join(', ')}.`,
            ]),
      ];
      return {
        content: [
          text(
            `Saved "${output.data.title}" as a new layout in the account (id ${JSON.stringify(saved.value.id)}). It shows in the app after the next sync.\n${[...lines, output.content].join('\n')}`
          ),
        ],
        structuredContent: {
          layoutId: saved.value.id,
          designs: made.designs,
          plainBins: [...[...made.failed.values()].flat(), ...noLipStashed],
          plan: output.data,
        },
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
      const run = await runDesignBin(input, {
        origin,
        ...(photoScansOn() ? { scanPhotos } : {}),
      });
      if (run.isError || run.data === undefined || run.design === undefined) {
        return toolFailure('input', run.content);
      }
      const saved = await store.addDesign(account.userId, run.design);
      if (!isOk(saved)) {
        return toolFailure(saved.error.reason, `The design was not saved. ${saved.error.message}`);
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

function saveCutoutsTool(server: McpServer, account: McpAccount, store: AccountStore): void {
  server.registerTool(
    'save_cutouts',
    {
      title: 'Save pockets to my cutout library',
      description: SAVE_CUTOUTS_DESCRIPTION,
      inputSchema: saveCutoutsInput,
      outputSchema: savedCutoutsData,
      annotations: { ...WRITE, title: 'Save pockets to my cutout library' },
    },
    async (input) => {
      const picked = await cutoutsForLibrary(input);
      if (!isOk(picked)) return toolFailure('input', picked.error);
      const { name, content, count } = picked.value;
      const saved = await store.addCutoutItem(account.userId, { name, content });
      if (!isOk(saved)) {
        return toolFailure(
          saved.error.reason,
          `The pockets were not saved. ${saved.error.message}`
        );
      }
      return {
        content: [
          text(
            `Saved ${count === 1 ? '1 cutout' : `${count} cutouts`} as ${JSON.stringify(name)}, a new item in the cutout library of the account (id ${JSON.stringify(saved.value.id)}). It shows in the library of the bin designer after the next sync.`
          ),
        ],
        structuredContent: { itemId: saved.value.id, name, cutouts: count },
      };
    }
  );
}
