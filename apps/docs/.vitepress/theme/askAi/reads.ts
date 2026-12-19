import {
  PROPOSE_CHANGES,
  READER_TOOL_NAMES,
  formatMyLayouts,
  formatMySettings,
  formatReadMyLayout,
} from '@/agent/contract';
import type {
  MyLayoutsData,
  MySettingsData,
  ReadMyLayoutData,
  ReaderToolName,
} from '@/agent/contract';
import type { PreparedCall } from '@/agent/client/session';
import { SEVERAL_SETS, prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { runReaderTool } from '@/agent/reader/readers';
import type { ReaderSource } from '@/agent/reader/readers';
import { proposeChangesInput, publicProposeChangesInput } from '@/agent/contract/changes';
import { isOk } from '@/core/result';
import { readLayout, readLibraryIndex, readPrinterSettings } from '@/core/storage';
import { changeLinkUrl } from '@/shared/changes/changeLink';

/** What a change call carries to the card: the link that opens the set in the app. */
export interface ChangeLink {
  readonly link: string;
  readonly count: number;
}

// The layout that the app opens first: the library's active one, as stored.
async function savedOpenLayout(): Promise<OpenLayout | null> {
  const library = await readLibraryIndex();
  if (!isOk(library) || library.value === null) return null;
  const { entries, activeLayoutId } = library.value;
  const id = entries.some((entry) => entry.id === activeLayoutId)
    ? activeLayoutId
    : entries.at(0)?.id;
  if (id === undefined) return null;
  const layout = await readLayout(id);
  return isOk(layout) && layout.value !== null ? { id, layout: layout.value } : null;
}

/**
 * A change on the docs runs on the reader's saved layout, as the app would
 * run it. One that fits becomes a `#changes=` link that the card opens in
 * the app; one that the app refuses goes back to the model at once.
 */
function titleOf(input: unknown): string {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : 'Changes to your layout';
}

export async function prepareChange(call: {
  readonly id: string;
  readonly input: unknown;
}): Promise<PreparedCall> {
  const base: PreparedCall = {
    id: call.id,
    kind: 'change',
    title: titleOf(call.input),
    preview: null,
    data: null,
    unavailable: true,
  };
  try {
    // The app reads a link with the plain ops only, so this goes before the app's own rules.
    if (
      proposeChangesInput.safeParse(call.input).success &&
      !publicProposeChangesInput.safeParse(call.input).success
    ) {
      const reason =
        'A link to the app cannot carry a drawer margin or a link to a design. Give the reader the steps in the bin inspector instead.';
      return { ...base, unavailable: false, settled: { outcome: 'refused', change: null, reason } };
    }
    const prepared = prepareChanges(await savedOpenLayout(), call.input);
    if (prepared.kind === 'unavailable') return base;
    if (prepared.kind === 'refused') return { ...base, unavailable: false, settled: prepared.data };
    const link = changeLinkUrl(window.location.origin, prepared.changeSet);
    if (!isOk(link)) {
      const reason = 'The changes are too many for one link to the app. Propose fewer at a time.';
      return { ...base, unavailable: false, settled: { outcome: 'refused', change: null, reason } };
    }
    const data: ChangeLink = { link: link.value, count: prepared.changeSet.ops.length };
    return { ...base, unavailable: false, data };
  } catch {
    return base;
  }
}

const source: ReaderSource = {
  library: readLibraryIndex,
  layout: readLayout,
  settings: () => Promise.resolve(readPrinterSettings()),
};

const isReaderTool = (name: string): name is ReaderToolName =>
  (READER_TOOL_NAMES as readonly string[]).includes(name);

function shown(name: ReaderToolName, data: unknown): { title: string; preview: string } {
  if (name === 'list_my_layouts') {
    const list = data as MyLayoutsData;
    return { title: `Your saved layouts (${list.total})`, preview: formatMyLayouts(list) };
  }
  if (name === 'read_my_layout') {
    const read = data as ReadMyLayoutData;
    return {
      title: read.layout ? `Your layout “${read.layout.name}”` : 'A layout you do not have',
      preview: formatReadMyLayout(read),
    };
  }
  return { title: 'Your printer settings', preview: formatMySettings(data as MySettingsData) };
}

/** Runs a read in this browser, before the reader decides, so the panel can show what it shares. */
export async function prepareRead(call: {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}): Promise<PreparedCall> {
  if (call.name === PROPOSE_CHANGES) return prepareChange(call);
  const unavailable = {
    id: call.id,
    title: 'Your data',
    preview: null,
    data: null,
    unavailable: true,
  };
  if (!isReaderTool(call.name)) return unavailable;
  try {
    const run = await runReaderTool(source, call.name, call.input);
    if (!isOk(run)) return unavailable;
    return { id: call.id, ...shown(call.name, run.value), data: run.value, unavailable: false };
  } catch {
    return unavailable;
  }
}

interface Call {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

/**
 * Every call of a request. A request with more than one change set sends
 * each back to the model, as one link opens one set in the app.
 */
export function prepareReads(calls: readonly Call[]): Promise<PreparedCall[]> {
  const several = calls.filter((call) => call.name === PROPOSE_CHANGES).length > 1;
  return Promise.all(
    calls.map((call) =>
      several && call.name === PROPOSE_CHANGES
        ? Promise.resolve<PreparedCall>({
            id: call.id,
            kind: 'change',
            title: titleOf(call.input),
            preview: null,
            data: null,
            unavailable: false,
            settled: SEVERAL_SETS,
          })
        : prepareRead(call)
    )
  );
}
