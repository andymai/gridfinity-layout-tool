import { z } from 'zod';
import {
  CHANGES_DECLINED,
  CHANGES_UNAVAILABLE,
  PROPOSE_CHANGES,
  APPEARANCE_CHANGES_DECLINED,
  APPEARANCE_CHANGES_UNAVAILABLE,
  BASEPLATE_CHANGES_DECLINED,
  BASEPLATE_CHANGES_UNAVAILABLE,
  CUTOUT_CHANGES_DECLINED,
  CUTOUT_CHANGES_UNAVAILABLE,
  DESIGN_CHANGES_DECLINED,
  DESIGN_CHANGES_UNAVAILABLE,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  READER_LIMITS,
  RENAME_ITEM,
  RENAME_ITEM_DECLINED,
  RENAME_ITEM_UNAVAILABLE,
  formatRenameItem,
  renameItemData,
  CREATE_BIN_DESIGNS,
  CREATE_BIN_DESIGNS_DECLINED,
  CREATE_BIN_DESIGNS_UNAVAILABLE,
  createBinDesignsData,
  formatCreateBinDesigns,
  SEND_REPORT,
  SEND_REPORT_DECLINED,
  SEND_REPORT_UNAVAILABLE,
  formatSendReport,
  sendReportData,
  MANAGE_ITEM,
  MANAGE_ITEM_DECLINED,
  MANAGE_ITEM_UNAVAILABLE,
  formatManageItem,
  manageItemData,
  OPEN_EXPORT,
  OPEN_EXPORT_DECLINED,
  OPEN_EXPORT_UNAVAILABLE,
  formatOpenExport,
  openExportData,
  OPEN_COPY_SETTINGS,
  OPEN_COPY_SETTINGS_DECLINED,
  OPEN_COPY_SETTINGS_UNAVAILABLE,
  formatOpenCopySettings,
  openCopySettingsData,
  SEE_PREVIEW,
  SEE_PREVIEW_DECLINED,
  SEE_PREVIEW_UNAVAILABLE,
  formatSeePreview,
  seePreviewData,
  SEE_PHOTO,
  SEE_PHOTO_UNAVAILABLE,
  formatSeePhoto,
  seePhotoData,
  SEE_LAYOUT,
  SEE_LAYOUT_DECLINED,
  SEE_LAYOUT_UNAVAILABLE,
  formatSeeLayout,
  seeLayoutData,
  formatMyDesigns,
  formatProposeCutoutChanges,
  holdsOwnCallOps,
  packCallFor,
  formatProposeDesignChanges,
  formatProposeAppearanceChanges,
  formatProposeBaseplateChanges,
  formatMyLayouts,
  formatMySettings,
  formatProposeChanges,
  formatReadMyBaseplate,
  formatReadMyCutouts,
  formatFindBuildCause,
  formatReadMyDesign,
  formatReadMyLayout,
  formatReadPhotoOutlines,
  appDesignsData,
  photoScaleFacts,
  proposeAppearanceChangesData,
  proposeBaseplateChangesData,
  proposeCutoutChangesData,
  proposeDesignChangesData,
  myLayoutsData,
  mySettingsData,
  proposeChangesData,
  readMyBaseplateData,
  readMyCutoutsData,
  findBuildCauseData,
  appReadMyDesignData,
  appReadMyLayoutData,
  readPhotoOutlinesData,
} from '../agent/index.js';
import type {
  AppDesignsData,
  ProposeAppearanceChangesData,
  ProposeBaseplateChangesData,
  ProposeCutoutChangesData,
  ProposeDesignChangesData,
  MyLayoutsData,
  MySettingsData,
  PhotoScaleFacts,
  ProposeChangesData,
  ReadMyBaseplateData,
  ReadMyCutoutsData,
  FindBuildCauseData,
  AppReadMyDesignData,
  AppReadMyLayoutData,
  ReadPhotoOutlinesData,
  RenameItemData,
  CreateBinDesignsData,
  SendReportData,
  ManageItemData,
  OpenExportData,
  OpenCopySettingsData,
  SeePreviewData,
  SeeLayoutData,
  SeePhotoData,
} from '../agent/index.js';
import { picturesMatch } from './picture.js';
import type { PictureNote } from './picture.js';
import type { Door, StepKind, StepText, ToolRun } from './tools.js';

/**
 * A tool that the reader's browser runs on their own data once they allow it.
 * The browser sends structured data. This side checks it against the tool's
 * schema and writes the text that the model reads, so no text from the
 * browser reaches the model outside a checked field.
 */
export interface ClientTool {
  readonly kind: StepKind;
  /** The step label, also while the panel waits for the reader. */
  label(input: unknown): string;
  /** The same label as a key and values, for a panel that translates it. */
  readonly step: StepText;
  readonly output: z.ZodType;
  /** `sent` is false where the model reads the text in place of the picture that a result names. */
  format(data: unknown, input: unknown, sent?: boolean): string;
  /** The picture that a result names, which the resumes of its turn carry as bytes. */
  picture?(data: unknown): PictureNote | null;
  /** What the model reads when the reader says no, for a tool whose no is not a refusal to share. */
  readonly declined?: string;
  readonly unavailable?: string;
  /** What the model reads when the reader asked a new question instead of answering. */
  readonly skipped?: string;
  /** The data that an earlier, compact turn keeps; it must still pass `output`. Absent: all of it. */
  compact?(data: unknown): unknown;
}

export type ClientTools = ReadonlyMap<string, ClientTool>;

// A layout read past this size keeps its bins, ids, places and sizes, and
// counts each bin's items instead of listing them.
const LAYOUT_COMPACT_CHARS = 6000;

function compactLayoutRead(data: unknown): unknown {
  const parsed = appReadMyLayoutData.safeParse(data);
  if (!parsed.success || parsed.data.layout === null) return data;
  if (formatReadMyLayout(parsed.data).length <= LAYOUT_COMPACT_CHARS) return data;
  const { layout } = parsed.data;
  return {
    ...parsed.data,
    layout: {
      ...layout,
      bins: layout.bins.map((bin) => ({
        ...bin,
        items: [],
        // The trimmed copy must still pass the read's schema on each rebuild.
        moreItems: Math.min(READER_LIMITS.COUNT, bin.moreItems + bin.items.length),
      })),
    },
  };
}

const READS: readonly (readonly [string, ClientTool])[] = [
  [
    'list_my_layouts',
    {
      kind: 'yours',
      label: () => 'Listing your layouts',
      step: { key: 'listLayouts' },
      output: myLayoutsData,
      format: (data) => formatMyLayouts(data as MyLayoutsData),
    },
  ],
  [
    'read_my_layout',
    {
      kind: 'yours',
      label: () => 'Reading your layout',
      step: { key: 'readLayout' },
      output: appReadMyLayoutData,
      format: (data) => formatReadMyLayout(data as AppReadMyLayoutData),
      compact: compactLayoutRead,
    },
  ],
  [
    'read_my_settings',
    {
      kind: 'yours',
      label: () => 'Reading your printer settings',
      step: { key: 'readSettings' },
      output: mySettingsData,
      format: (data) => formatMySettings(data as MySettingsData),
    },
  ],
];

function summaryOf(input: unknown): string {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary.slice(0, 200) : '';
}

/**
 * The browser tools: reads of the reader's own data, and propose_changes, an
 * act that the app applies and the docs hand to the app.
 */
export const CLIENT_TOOLS: ClientTools = new Map<string, ClientTool>([
  ...READS,
  [
    PROPOSE_CHANGES,
    {
      kind: 'change',
      label: () => 'Preparing changes to your layout',
      step: { key: 'proposeChanges' },
      output: proposeChangesData,
      format: (data, input) => formatProposeChanges(data as ProposeChangesData, summaryOf(input)),
      declined: CHANGES_DECLINED,
      unavailable: CHANGES_UNAVAILABLE,
    },
  ],
]);

// Reads of designs and baseplates, which only the app door lists.
const APP_READS: readonly (readonly [string, ClientTool])[] = [
  [
    'list_my_designs',
    {
      kind: 'yours',
      label: () => 'Listing your designs',
      step: { key: 'listDesigns' },
      output: appDesignsData,
      format: (data) => formatMyDesigns(data as AppDesignsData),
    },
  ],
  [
    'read_my_design',
    {
      kind: 'yours',
      label: () => 'Reading your design',
      step: { key: 'readDesign' },
      output: appReadMyDesignData,
      format: (data) => formatReadMyDesign(data as AppReadMyDesignData),
    },
  ],
  [
    'read_my_baseplate',
    {
      kind: 'yours',
      label: () => 'Reading your baseplate settings',
      step: { key: 'readBaseplate' },
      output: readMyBaseplateData,
      format: (data) => formatReadMyBaseplate(data as ReadMyBaseplateData),
    },
  ],
  [
    'read_my_cutouts',
    {
      kind: 'yours',
      label: () => 'Reading the pockets of your design',
      step: { key: 'readCutouts' },
      output: readMyCutoutsData,
      format: (data) => formatReadMyCutouts(data as ReadMyCutoutsData),
    },
  ],
  [
    'find_build_cause',
    {
      kind: 'yours',
      label: () => 'Finding what breaks the build',
      step: { key: 'findBuildCause' },
      output: findBuildCauseData,
      format: (data) => formatFindBuildCause(data as FindBuildCauseData),
      unavailable:
        'The app could not run the search in this browser, so the cause is not known. Do not guess one.',
    },
  ],
  [
    'read_photo_outlines',
    {
      kind: 'yours',
      label: () => 'Tracing the tools in your photo',
      step: { key: 'readPhotoOutlines' },
      output: readPhotoOutlinesData,
      format: (data) => formatReadPhotoOutlines(data as ReadPhotoOutlinesData),
      unavailable:
        'The app could not trace the photo in this browser. Ask the reader for the sizes of the tool.',
    },
  ],
  [
    SEE_PREVIEW,
    {
      kind: 'yours',
      label: () => 'Looking at the preview',
      step: { key: 'seePreview' },
      output: seePreviewData,
      format: (data, _input, sent = false) => formatSeePreview(data as SeePreviewData, sent),
      picture: (data) => {
        const seen = data as SeePreviewData;
        return seen.outcome === 'shown' ? seen : null;
      },
      declined: SEE_PREVIEW_DECLINED,
      unavailable: SEE_PREVIEW_UNAVAILABLE,
    },
  ],
  [
    SEE_LAYOUT,
    {
      kind: 'yours',
      label: () => 'Looking at the layout',
      step: { key: 'seeLayout' },
      output: seeLayoutData,
      format: (data, _input, sent = false) => formatSeeLayout(data as SeeLayoutData, sent),
      picture: (data) => {
        const seen = data as SeeLayoutData;
        return seen.outcome === 'shown' ? seen : null;
      },
      declined: SEE_LAYOUT_DECLINED,
      unavailable: SEE_LAYOUT_UNAVAILABLE,
    },
  ],
  [
    SEE_PHOTO,
    {
      kind: 'yours',
      label: () => 'Looking at your photo again',
      step: { key: 'seePhoto' },
      output: seePhotoData,
      format: (data, _input, sent = false) => formatSeePhoto(data as SeePhotoData, sent),
      picture: (data) => {
        const seen = data as SeePhotoData;
        return seen.outcome === 'shown' ? seen : null;
      },
      unavailable: SEE_PHOTO_UNAVAILABLE,
    },
  ],
];

const APP_TOOLS: ClientTools = new Map<string, ClientTool>([
  ...CLIENT_TOOLS,
  ...APP_READS,
  [
    PROPOSE_APPEARANCE_CHANGES,
    {
      kind: 'change',
      label: () => 'Preparing changes to the appearance',
      step: { key: 'proposeAppearanceChanges' },
      output: proposeAppearanceChangesData,
      format: (data, input) =>
        formatProposeAppearanceChanges(data as ProposeAppearanceChangesData, summaryOf(input)),
      declined: APPEARANCE_CHANGES_DECLINED,
      unavailable: APPEARANCE_CHANGES_UNAVAILABLE,
    },
  ],
  [
    PROPOSE_BASEPLATE_CHANGES,
    {
      kind: 'change',
      label: () => 'Preparing changes to your baseplate',
      step: { key: 'proposeBaseplateChanges' },
      output: proposeBaseplateChangesData,
      format: (data, input) =>
        formatProposeBaseplateChanges(data as ProposeBaseplateChangesData, summaryOf(input)),
      declined: BASEPLATE_CHANGES_DECLINED,
      unavailable: BASEPLATE_CHANGES_UNAVAILABLE,
    },
  ],
  [
    PROPOSE_DESIGN_CHANGES,
    {
      kind: 'change',
      label: () => 'Preparing changes to your design',
      step: { key: 'proposeDesignChanges' },
      output: proposeDesignChangesData,
      format: (data, input) =>
        formatProposeDesignChanges(data as ProposeDesignChangesData, summaryOf(input)),
      declined: DESIGN_CHANGES_DECLINED,
      unavailable: DESIGN_CHANGES_UNAVAILABLE,
    },
  ],
  [
    PROPOSE_CUTOUT_CHANGES,
    {
      kind: 'change',
      label: () => 'Preparing changes to your pockets',
      step: { key: 'proposeCutoutChanges' },
      output: proposeCutoutChangesData,
      format: (data, input) =>
        formatProposeCutoutChanges(
          data as ProposeCutoutChangesData,
          summaryOf(input),
          (input as { board?: unknown } | null)?.board === 'raised' ? 'raised' : 'floor',
          holdsOwnCallOps(input),
          packCallFor(input)
        ),
      declined: CUTOUT_CHANGES_DECLINED,
      unavailable: CUTOUT_CHANGES_UNAVAILABLE,
    },
  ],
  [
    RENAME_ITEM,
    {
      kind: 'change',
      label: () => 'Preparing a new name',
      step: { key: 'renameItem' },
      output: renameItemData,
      format: (data) => formatRenameItem(data as RenameItemData),
      declined: RENAME_ITEM_DECLINED,
      unavailable: RENAME_ITEM_UNAVAILABLE,
    },
  ],
  [
    MANAGE_ITEM,
    {
      kind: 'change',
      label: () => 'Preparing your saved items',
      step: { key: 'manageItem' },
      output: manageItemData,
      format: (data) => formatManageItem(data as ManageItemData),
      declined: MANAGE_ITEM_DECLINED,
      unavailable: MANAGE_ITEM_UNAVAILABLE,
    },
  ],
  [
    CREATE_BIN_DESIGNS,
    {
      kind: 'change',
      label: () => 'Preparing designs for your bins',
      step: { key: 'createBinDesigns' },
      output: createBinDesignsData,
      format: (data) => formatCreateBinDesigns(data as CreateBinDesignsData),
      declined: CREATE_BIN_DESIGNS_DECLINED,
      unavailable: CREATE_BIN_DESIGNS_UNAVAILABLE,
    },
  ],
  [
    SEND_REPORT,
    {
      kind: 'change',
      label: () => 'Writing a report',
      step: { key: 'sendReport' },
      output: sendReportData,
      format: (data) => formatSendReport(data as SendReportData),
      declined: SEND_REPORT_DECLINED,
      unavailable: SEND_REPORT_UNAVAILABLE,
    },
  ],
  [
    OPEN_EXPORT,
    {
      kind: 'change',
      label: () => 'Preparing the export',
      step: { key: 'openExport' },
      output: openExportData,
      format: (data) => formatOpenExport(data as OpenExportData),
      declined: OPEN_EXPORT_DECLINED,
      unavailable: OPEN_EXPORT_UNAVAILABLE,
    },
  ],
  [
    OPEN_COPY_SETTINGS,
    {
      kind: 'change',
      label: () => 'Preparing the copy',
      step: { key: 'openCopySettings' },
      output: openCopySettingsData,
      format: (data) => formatOpenCopySettings(data as OpenCopySettingsData),
      declined: OPEN_COPY_SETTINGS_DECLINED,
      unavailable: OPEN_COPY_SETTINGS_UNAVAILABLE,
    },
  ],
]);

const CHANGE_SKIPPED_CONTENT =
  'The reader asked a new question instead of answering this card, so nothing was applied then. The new question can answer it, for example with a correction. The card stays in the chat, where the reader can review it again and apply it later, and this chat does not say so when they do. Read the item again before you say what it holds, or before you propose this change again.';

export const APP_CLIENT_TOOLS: ClientTools = new Map(
  [...APP_TOOLS].map(([name, tool]) => [
    name,
    tool.kind === 'change' ? { ...tool, skipped: CHANGE_SKIPPED_CONTENT } : tool,
  ])
);

/** The browser tools of a door. A call to a tool outside its door's map never runs. */
export const clientToolsFor = (door: Door): ClientTools =>
  door === 'app' ? APP_CLIENT_TOOLS : CLIENT_TOOLS;

export const MAX_CLIENT_RESULTS = 16;

export const OVER_LIMIT_CONTENT =
  "This turn reached its limit of reads of the reader's data. Answer with what you have.";

/**
 * A round whose browser calls would take the turn past MAX_CLIENT_RESULTS
 * asks the reader nothing: the server answers each call with the over-limit
 * error. The live loop and a rebuild apply this rule at the same places, so
 * a stored turn never holds more results than a request may carry.
 */
export function overClientLimit(answered: number, calls: number): boolean {
  return answered + calls > MAX_CLIENT_RESULTS;
}
const MAX_RESULT_BYTES = 32 * 1024;

export const clientResultSchema = z.discriminatedUnion('status', [
  z
    .object({ callId: z.string().max(200), status: z.literal('shared'), data: z.unknown() })
    .strict(),
  z.object({ callId: z.string().max(200), status: z.literal('declined') }).strict(),
  z.object({ callId: z.string().max(200), status: z.literal('unavailable') }).strict(),
  z.object({ callId: z.string().max(200), status: z.literal('outdated') }).strict(),
  z.object({ callId: z.string().max(200), status: z.literal('failed') }).strict(),
]);
export type ClientResult = z.infer<typeof clientResultSchema>;

/**
 * A stored turn's results. Only the server writes `skipped`: it closes the
 * calls of a request that the reader passed with a new question, so a
 * request from the browser cannot carry it.
 */
export const storedResultSchema = z.union([
  clientResultSchema,
  z.object({ callId: z.string().max(200), status: z.literal('skipped') }).strict(),
]);
export type StoredResult = z.infer<typeof storedResultSchema>;

export const DECLINED_CONTENT = 'The reader chose not to share this. Answer without it.';
export const SKIPPED_CONTENT =
  'The reader asked a new question instead of answering this request, so nothing was shared or applied. The new question can answer it, for example with a correction.';
export const UNAVAILABLE_CONTENT =
  "The reader's browser could not read this data, for example in a private window. Answer without it.";

export const OUTDATED_CONTENT =
  "The reader's app is an older version that does not have this step, so nothing was read or changed. The app offers them a Reload button that updates it. Tell the reader to reload, then to ask again. Do not call this tool again in this answer, and do not say that their data cannot be read.";
export const FAILED_CONTENT =
  'The app hit an error while it applied this, so it can be not done or only partly done. Read the item again before you say what changed. Tell the reader that the app failed, not that their data cannot be read.';

const toolUseBlock = z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string() });

export function photoScaleOf(
  messages: readonly unknown[],
  results: readonly StoredResult[]
): PhotoScaleFacts | undefined {
  const reads = new Set(
    messages.flatMap((content) =>
      (Array.isArray(content) ? content : []).flatMap((block: unknown) => {
        const parsed = toolUseBlock.safeParse(block);
        return parsed.success && parsed.data.name === 'read_photo_outlines' ? [parsed.data.id] : [];
      })
    )
  );
  const last = results.findLast((result) => result.status === 'shared' && reads.has(result.callId));
  if (last?.status !== 'shared') return undefined;
  const parsed = readPhotoOutlinesData.safeParse(last.data);
  return parsed.success ? (photoScaleFacts(parsed.data) ?? undefined) : undefined;
}

/**
 * The model's tool result for one browser result, or null when it does not fit
 * its tool. `picture` is the JPEG that the result names, sent with the resume
 * of its own turn: it must match the hash and the size that the result signed.
 */
export function clientRun(
  tool: ClientTool,
  input: unknown,
  result: StoredResult,
  picture?: string
): ToolRun | null {
  const label = tool.label(input);
  if (picture !== undefined && result.status !== 'shared') return null;
  if (result.status === 'skipped')
    return { isError: false, label, content: tool.skipped ?? SKIPPED_CONTENT };
  if (result.status === 'declined')
    return { isError: false, label, content: tool.declined ?? DECLINED_CONTENT };
  if (result.status === 'outdated') return { isError: true, label, content: OUTDATED_CONTENT };
  if (result.status === 'failed') return { isError: true, label, content: FAILED_CONTENT };
  if (result.status === 'unavailable')
    return { isError: true, label, content: tool.unavailable ?? UNAVAILABLE_CONTENT };
  if (Buffer.byteLength(JSON.stringify(result.data ?? null)) > MAX_RESULT_BYTES) return null;
  const parsed = tool.output.safeParse(result.data);
  if (!parsed.success) return null;
  if (picture === undefined) {
    return { isError: false, label, content: tool.format(parsed.data, input, false) };
  }
  const note = tool.picture?.(parsed.data) ?? null;
  if (note === null || !picturesMatch(picture, note)) return null;
  return { isError: false, label, content: tool.format(parsed.data, input, true), image: picture };
}
