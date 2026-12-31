import { CLIENT_TOOLS } from './clientTools.js';
import type { ClientTools, StoredResult } from './clientTools.js';
import type { ToolRun, ToolRunner } from './tools.js';

/** The questions and answers that compaction in place keeps word for word. */
export const KEEP_TURNS = 4;

// What the app computed: later answers can need each number and id as it was.
const VERBATIM: ReadonlySet<string> = new Set([
  'drawer_fit',
  'plan_layout',
  'split_plan',
  'bin_size_for',
  'print_estimate',
  'printer_bed',
]);
const PAGE_CHARS = 1500;
const SEARCH_CHARS = 1500;
const OTHER_CHARS = 4000;

export const PAGE_NOTE =
  'This page was read earlier in the chat, and the answer there used its text. Only its outline is kept here, so a fact of that answer is not wrong because it is missing here. Call read_page again for the text, also before you correct that answer.';
const CUT_NOTE = '[The rest of this earlier result is left out. Call the tool again for it.]';

function outline(markdown: string): string[] {
  let fenced = false;
  return markdown.split('\n').filter((line) => {
    if (line.startsWith('```')) fenced = !fenced;
    return !fenced && /^#{1,6} /.test(line);
  });
}

/**
 * The text that a server tool's result keeps in an earlier, compact turn. A
 * docs page or search can run again, so it keeps what finds it again.
 */
export function compactServerResult(name: string, content: string): string {
  if (VERBATIM.has(name)) return content;
  if (name === 'read_page') {
    return content.length <= PAGE_CHARS ? content : [PAGE_NOTE, ...outline(content)].join('\n');
  }
  if (name === 'search_docs') {
    if (content.length <= SEARCH_CHARS) return content;
    return content
      .split('\n')
      .filter((line) => !line.startsWith('   '))
      .join('\n');
  }
  return content.length <= OTHER_CHARS ? content : `${content.slice(0, OTHER_CHARS)}\n${CUT_NOTE}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * A server tool's result as an earlier, compact turn holds it. A page keeps the
 * outline of all its sections, whichever ones the call opened, so a later
 * question finds the others.
 */
export function compactRun(
  run: ToolRunner,
  call: { readonly name: string; readonly input: unknown },
  locale: string,
  ran: ToolRun = run(call.name, call.input, locale)
): ToolRun {
  const full =
    call.name === 'read_page' && !ran.isError && isRecord(call.input) && 'sections' in call.input
      ? run(call.name, { link: call.input.link }, locale)
      : ran;
  return { ...ran, content: compactServerResult(call.name, full.content) };
}

/**
 * An image anywhere in stored data becomes a note that names it and keeps its
 * traced outlines, so a photo goes to the model once and never travels back.
 */
export function compactImages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactImages);
  if (!isRecord(value)) return value;
  if (value.type === 'image' && 'source' in value) {
    const name = typeof value.name === 'string' ? value.name : undefined;
    return {
      type: 'image_note',
      ...(name === undefined ? {} : { name }),
      note: `An image${name === undefined ? '' : `, ${name},`} was here. It is left out of this earlier turn.`,
      ...(value.outlines === undefined ? {} : { outlines: value.outlines }),
    };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, compactImages(item)]));
}

const THINKING: ReadonlySet<unknown> = new Set(['thinking', 'redacted_thinking']);

function stripThinking(content: unknown): unknown {
  return Array.isArray(content)
    ? content.filter((block) => !(isRecord(block) && THINKING.has(block.type)))
    : content;
}

/**
 * The API binds each thinking block to everything before it. A turn whose
 * earlier messages changed under it keeps its text and tool calls, without
 * the thinking that would no longer verify.
 */
export function withoutThinking(messages: readonly unknown[]): unknown[] {
  return messages.map(stripThinking);
}

function toolCalls(content: unknown): { id: string; name: string; input: unknown }[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) =>
    isRecord(block) &&
    block.type === 'tool_use' &&
    typeof block.id === 'string' &&
    typeof block.name === 'string'
      ? [{ id: block.id, name: block.name, input: block.input }]
      : []
  );
}

export interface CompactSource {
  readonly locale: string;
  readonly messages: readonly unknown[];
  readonly results?: readonly StoredResult[];
}

export interface CompactCopy {
  readonly messages: unknown[];
  readonly results?: StoredResult[];
  readonly compact: true;
}

/**
 * The copy of a finished turn that the server signs and the panel sends back:
 * browser data trimmed by each tool's rule, images as notes, and the thinking
 * dropped from each message after the first result that the copy changes.
 * A rebuild trims the server results of a compact turn the same way.
 */
export function compactTurn(
  turn: CompactSource,
  run: ToolRunner,
  clientTools: ClientTools = CLIENT_TOOLS
): CompactCopy {
  const names = new Map(turn.messages.flatMap(toolCalls).map((call) => [call.id, call.name]));
  const changed = new Set<string>();
  const results = (turn.results ?? []).map((result): StoredResult => {
    if (result.status !== 'shared') return result;
    const tool = clientTools.get(names.get(result.callId) ?? '');
    const data = compactImages(tool?.compact ? tool.compact(result.data) : result.data);
    if (JSON.stringify(data) === JSON.stringify(result.data)) return result;
    changed.add(result.callId);
    return { ...result, data };
  });
  const trimmed = (call: { id: string; name: string; input: unknown }): boolean => {
    if (clientTools.has(call.name)) return changed.has(call.id);
    const ran = run(call.name, call.input, turn.locale);
    return compactRun(run, call, turn.locale, ran).content !== ran.content;
  };
  const cut = turn.messages.findIndex((content) => toolCalls(content).some(trimmed));
  const messages =
    cut < 0
      ? [...turn.messages]
      : turn.messages.map((content, i) => (i > cut ? stripThinking(content) : content));
  return { messages, ...(turn.results === undefined ? {} : { results }), compact: true };
}
