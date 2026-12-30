import type { PlanView } from '@/agent/contract';
import { levelOf } from './level';
import type { AnswerLevel } from './sessionTypes';

/** A finished turn as the server signed it, sent back so that a follow-up keeps its context. */
export interface StoredTurn {
  readonly question: string;
  readonly page: string;
  readonly locale: string;
  readonly signature: string;
  readonly messages: readonly unknown[];
  /** What the reader's browser sent for the turn's reads, as the server signed it. */
  readonly results?: readonly unknown[];
  /** The task command that the turn asked with, as the server signed it. */
  readonly command?: unknown;
  /** The hash and size of the photo that the turn asked with, as the server signed them. */
  readonly photo?: unknown;
  /** What the tool on screen showed when the turn asked, as the server signed it. */
  readonly onScreen?: unknown;
  /** Kept in this tab only, so the thumbs work after a reload; never sent back. */
  readonly traceId?: string;
  /** The plans the answer draws, by handle. Kept in this tab only; never sent back. */
  readonly plans?: Readonly<Record<string, PlanView>>;
  /**
   * The model had the reader's data for this answer, such as from turns that
   * a dropped turn later moved out of the chain. Kept in this tab only; never sent back.
   */
  readonly personal?: true;
  /** The level that answered. Kept in this tab only; never sent back. */
  readonly level?: AnswerLevel;
  /** The credits that the answer used. Kept in this tab only; never sent back. */
  readonly paid?: number;
  /** The server's signature formula, sent back as it came. */
  readonly v?: number;
  /** The server's compact copy, sent back as it came. */
  readonly compact?: true;
  /** The tokens of the turn's last round, as the server signed them. */
  readonly tokens?: number;
}

/** The earlier part of the chat, as the server condensed and signed it. */
export interface ChatSummary {
  readonly text: string;
  /** The chat's size when the server condensed it, as the server signed it. */
  readonly tokens?: number;
  readonly signature: string;
  /** A condensed turn held the reader's data. Kept in this tab only; never sent back. */
  readonly shared?: boolean;
}

/** The server's count of the chat, in tokens, and the body cap in bytes. */
export interface ChatSize {
  readonly used: number;
  readonly budget: number;
  readonly bodyLimit: number;
}

/** A condensed exchange, kept in this tab for display only and never sent again. */
export interface EarlierTurn {
  readonly question: string;
  /** Where the reader asked it, as the page value sent with it. */
  readonly page?: string;
  readonly text: string;
  /** The explanation of a `/check` above its fix card. */
  readonly lead?: string;
  readonly plans?: Readonly<Record<string, PlanView>>;
  /** The chat held the reader's data by this answer, so it links only to this site. */
  readonly personal?: true;
}

export interface Conversation {
  readonly sessionId: string;
  readonly summary?: ChatSummary;
  readonly turns: readonly StoredTurn[];
  readonly earlier?: readonly EarlierTurn[];
  /** The server's last count of the chat. */
  readonly size?: ChatSize;
}

/** What the server sends back when it condenses a chat: the kept turns follow the summary. */
export interface Condensed {
  readonly summary: ChatSummary;
  readonly turns: readonly StoredTurn[];
  readonly size: ChatSize | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function isPlanBin(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.label === 'string' &&
    typeof value.color === 'string' &&
    [value.x, value.y, value.width, value.depth, value.layer].every(isNumber)
  );
}

function isStashedBin(value: unknown): boolean {
  return isRecord(value) && typeof value.label === 'string' && typeof value.reason === 'string';
}

// The map puts the link in an href, so only a web link passes.
export function isPlanView(value: unknown): value is PlanView {
  return (
    isRecord(value) &&
    typeof value.handle === 'string' &&
    typeof value.title === 'string' &&
    typeof value.link === 'string' &&
    /^https?:\/\//.test(value.link) &&
    isRecord(value.grid) &&
    isNumber(value.grid.width) &&
    isNumber(value.grid.depth) &&
    Array.isArray(value.bins) &&
    value.bins.every(isPlanBin) &&
    Array.isArray(value.stashed) &&
    value.stashed.every(isStashedBin) &&
    (value.designBins === undefined ||
      (Number.isInteger(value.designBins) && (value.designBins as number) >= 0))
  );
}

// A plan stored by an older deploy may have another shape. Only the plan is
// dropped, so a follow-up keeps the turn's context.
function withValidPlans(turn: StoredTurn): StoredTurn {
  if (turn.plans === undefined) return turn;
  return {
    ...turn,
    plans: Object.fromEntries(Object.entries(turn.plans).filter(([, plan]) => isPlanView(plan))),
  };
}

export function isTurn(value: unknown): value is StoredTurn {
  return (
    isRecord(value) &&
    typeof value.question === 'string' &&
    typeof value.page === 'string' &&
    typeof value.locale === 'string' &&
    typeof value.signature === 'string' &&
    Array.isArray(value.messages) &&
    (value.results === undefined || Array.isArray(value.results)) &&
    (value.command === undefined || isRecord(value.command)) &&
    (value.photo === undefined || isRecord(value.photo)) &&
    (value.onScreen === undefined || typeof value.onScreen === 'string') &&
    (value.traceId === undefined || typeof value.traceId === 'string') &&
    (value.plans === undefined || isRecord(value.plans)) &&
    (value.personal === undefined || value.personal === true) &&
    (value.level === undefined || levelOf(value.level) !== null) &&
    (value.paid === undefined || isNumber(value.paid)) &&
    (value.v === undefined || isNumber(value.v)) &&
    (value.compact === undefined || value.compact === true) &&
    (value.tokens === undefined || isNumber(value.tokens))
  );
}

export function isSummary(value: unknown): value is ChatSummary {
  return (
    isRecord(value) &&
    typeof value.text === 'string' &&
    (value.tokens === undefined || isNumber(value.tokens)) &&
    typeof value.signature === 'string' &&
    (value.shared === undefined || typeof value.shared === 'boolean')
  );
}

export function sizeOf(value: unknown): ChatSize | null {
  if (!isRecord(value)) return null;
  const { used, budget, bodyLimit } = value;
  if (!isNumber(used) || !isNumber(budget) || !isNumber(bodyLimit)) return null;
  return used >= 0 && budget > 0 && bodyLimit > 0 ? { used, budget, bodyLimit } : null;
}

function isEarlier(value: unknown): value is EarlierTurn {
  return (
    isRecord(value) &&
    typeof value.question === 'string' &&
    (value.page === undefined || typeof value.page === 'string') &&
    typeof value.text === 'string' &&
    (value.lead === undefined || typeof value.lead === 'string') &&
    (value.plans === undefined || isRecord(value.plans)) &&
    (value.personal === undefined || value.personal === true)
  );
}

function withValidEarlierPlans(turn: EarlierTurn): EarlierTurn {
  if (turn.plans === undefined) return turn;
  return {
    ...turn,
    plans: Object.fromEntries(Object.entries(turn.plans).filter(([, plan]) => isPlanView(plan))),
  };
}

export function newConversation(newId: () => string): Conversation {
  return { sessionId: newId(), turns: [] };
}

function readStored(storage: Pick<Storage, 'getItem'> | null, key: string): unknown {
  try {
    return JSON.parse(storage?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function loadConversation(
  storage: Pick<Storage, 'getItem'> | null,
  key: string,
  newId: () => string
): Conversation {
  return parseConversation(readStored(storage, key)) ?? newConversation(newId);
}

/** A stored chat with each part that has another shape left out, or null when it is no chat. */
export function parseConversation(stored: unknown): Conversation | null {
  if (!isRecord(stored) || typeof stored.sessionId !== 'string' || !Array.isArray(stored.turns))
    return null;
  const size = sizeOf(stored.size);
  return {
    sessionId: stored.sessionId,
    ...(isSummary(stored.summary) ? { summary: stored.summary } : {}),
    turns: stored.turns.filter(isTurn).map(withValidPlans),
    ...(Array.isArray(stored.earlier)
      ? { earlier: stored.earlier.filter(isEarlier).map(withValidEarlierPlans) }
      : {}),
    ...(size ? { size } : {}),
  };
}

export function saveConversation(
  storage: Pick<Storage, 'setItem'> | null,
  key: string,
  conversation: Conversation
): void {
  try {
    storage?.setItem(key, JSON.stringify(conversation));
  } catch {
    // A full or blocked store keeps the chat for this page only.
  }
}

export function withTurn(conversation: Conversation, turn: StoredTurn): Conversation {
  return { ...conversation, turns: [...conversation.turns, turn] };
}

/**
 * The chat after the server condensed it: the signed summary, then the kept
 * turns as the server signed them again, with this tab's own fields carried
 * over. The server keeps the last turns only when every turn verified, so
 * they line up with the end of the chat. The rest stay for display only.
 */
export function condensed(conversation: Conversation, next: Condensed): Conversation {
  const cut = Math.max(0, conversation.turns.length - next.turns.length);
  const gone = conversation.turns.slice(0, cut);
  const kept = next.turns.map((turn, i) => {
    const { traceId, plans, personal, level, paid } = conversation.turns[cut + i] ?? {};
    return {
      ...turn,
      ...(traceId ? { traceId } : {}),
      ...(plans ? { plans } : {}),
      ...(personal ? { personal } : {}),
      ...(level ? { level } : {}),
      ...(paid ? { paid } : {}),
    };
  });
  const shared = conversation.summary?.shared === true || gone.some(sharedData);
  const earlier = earlierTurns(conversation, gone);
  const { text, tokens, signature } = next.summary;
  return {
    sessionId: conversation.sessionId,
    summary: {
      text,
      ...(tokens === undefined ? {} : { tokens }),
      signature,
      ...(shared ? { shared } : {}),
    },
    turns: kept,
    earlier,
    ...(next.size ? { size: next.size } : {}),
  };
}

/**
 * The chat after the server could not verify it: a new chain with no turns,
 * and the old questions and answers kept for display only.
 */
export function restarted(conversation: Conversation): Conversation {
  return {
    sessionId: conversation.sessionId,
    turns: [],
    earlier: earlierTurns(conversation, conversation.turns),
  };
}

// Shared data stays in the model's context for the rest of the chat, so each
// answer after it is personal, from the summary's flag on.
function earlierTurns(conversation: Conversation, gone: readonly StoredTurn[]): EarlierTurn[] {
  let shared = conversation.summary?.shared === true;
  return [
    ...(conversation.earlier ?? []),
    ...gone.map((turn) => {
      shared ||= sharedData(turn);
      return {
        question: turn.question,
        page: turn.page,
        text: answerText(turn),
        ...checkLead(turn.command, turn.messages),
        ...(turn.plans && Object.keys(turn.plans).length > 0 ? { plans: turn.plans } : {}),
        ...(shared ? { personal: true as const } : {}),
      };
    }),
  ];
}

export function withoutLastTurn(conversation: Conversation): Conversation {
  return { ...conversation, turns: conversation.turns.slice(0, -1) };
}

export function contentBlocks(content: unknown): Record<string, unknown>[] {
  return Array.isArray(content) ? content.filter(isRecord) : [];
}

/** The text before the last tool call is narration, never the answer. */
export function messageText(content: unknown): string {
  const blocks = contentBlocks(content);
  return blocks
    .slice(blocks.map((block) => block.type).lastIndexOf('tool_use') + 1)
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
    )
    .join('');
}

// The contract owns these names. Its modules carry their schemas, which the docs panel does not load.
const CHANGE_TOOLS: ReadonlySet<unknown> = new Set([
  'propose_changes',
  'propose_appearance_changes',
  'propose_baseplate_changes',
  'propose_design_changes',
  'propose_cutout_changes',
  'rename_item',
  'manage_item',
  'create_bin_designs',
  'send_report',
  'open_export',
  'open_copy_settings',
]);

/**
 * What the reader did with a change set. Created: the set made a new design.
 * An export card opens a window or does not, and a report goes out or does not,
 * which changes no setting.
 */
export type Decided =
  | 'applied'
  | 'created'
  | 'declined'
  | 'opened'
  | 'notOpened'
  | 'sent'
  | 'notSent'
  | 'unconfirmed';

/** A rename card of several items, or one whose Apply stopped: the items on it, and the old names that kept them. */
export interface RenameTally {
  readonly items: number;
  readonly unsaved?: readonly string[];
}

export interface StoredChange {
  readonly id: string;
  readonly summary: string;
  /** Absent for a set that the app refused, or that the docs handed to the app. */
  readonly decided?: Decided;
  readonly rename?: RenameTally;
}

function renameTally(
  input: Record<string, unknown> | undefined,
  result: Record<string, unknown> | undefined
): RenameTally | undefined {
  const items = 1 + (Array.isArray(input?.more) ? input.more.length : 0);
  const data = result?.status === 'shared' && isRecord(result.data) ? result.data : undefined;
  const unsaved =
    data?.outcome === 'applied' && Array.isArray(data.unsaved)
      ? data.unsaved.flatMap((one) =>
          isRecord(one) && typeof one.from === 'string' ? [one.from] : []
        )
      : [];
  if (items === 1 && unsaved.length === 0) return undefined;
  return { items: Math.max(items, unsaved.length + 1), ...(unsaved.length > 0 ? { unsaved } : {}) };
}

function decidedOf(
  result: Record<string, unknown> | undefined,
  exported: boolean,
  reported: boolean
): Decided | undefined {
  if (result?.status === 'declined') {
    return exported ? 'notOpened' : reported ? 'notSent' : 'declined';
  }
  if (result?.status !== 'shared' || !isRecord(result.data)) return undefined;
  if (exported) return result.data.outcome === 'opened' ? 'opened' : undefined;
  if (reported) {
    const { outcome } = result.data;
    if (outcome === 'sent' || outcome === 'unconfirmed') return outcome;
    return result.data.tried === true ? 'notSent' : undefined;
  }
  if (result.data.outcome !== 'applied') return undefined;
  return result.data.created === true ? 'created' : 'applied';
}

function itemNames({ name, more }: Record<string, unknown>): unknown {
  if (!Array.isArray(more)) return name;
  return [name, ...more.map((one) => (isRecord(one) ? one.name : undefined))]
    .filter((one) => typeof one === 'string')
    .join(', ');
}

/** What a message says next to its calls, when it proposes a change. */
function changeLead(content: unknown): string {
  const blocks = contentBlocks(content);
  if (!blocks.some((block) => block.type === 'tool_use' && CHANGE_TOOLS.has(block.name))) return '';
  return blocks
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
    )
    .join('')
    .trim();
}

const isCheck = (command: StoredTurn['command']): boolean =>
  isRecord(command) && command.name === 'check';

/**
 * The explanation that a `/check` gave with its fix. A model that sends a refused change again can
 * write a new line with it, so the first one counts.
 */
export function checkLead(
  command: StoredTurn['command'],
  messages: readonly unknown[]
): { readonly lead?: string } {
  if (!isCheck(command)) return {};
  const lead = messages.map(changeLead).find((text) => text !== '');
  return lead === undefined ? {} : { lead };
}

/** The change sets that a stored turn proposed, so a reload can show what became of each. */
export function changeCalls(turn: Pick<StoredTurn, 'messages' | 'results'>): StoredChange[] {
  const results = (turn.results ?? []).filter(isRecord);
  return turn.messages.flatMap((content) =>
    contentBlocks(content).flatMap((block) => {
      const { id } = block;
      if (block.type !== 'tool_use' || !CHANGE_TOOLS.has(block.name)) return [];
      if (typeof id !== 'string') return [];
      const input = isRecord(block.input) ? block.input : undefined;
      const result = results.find((one) => one.callId === id);
      const exported = block.name === 'open_export' || block.name === 'open_copy_settings';
      const reported = block.name === 'send_report';
      // A window names no change: its row names the design whose window opened.
      // A saved item's row names the item, which the input of an open gives by id only.
      const summary =
        exported || block.name === 'manage_item'
          ? isRecord(result?.data)
            ? itemNames(result.data)
            : undefined
          : block.name === 'rename_item'
            ? input?.name
            : reported
              ? input?.text
              : input?.summary;
      const decided = decidedOf(result, exported, reported);
      const rename = block.name === 'rename_item' ? renameTally(input, result) : undefined;
      return [
        {
          id,
          summary: typeof summary === 'string' ? summary : '',
          ...(decided === undefined ? {} : { decided }),
          ...(rename === undefined ? {} : { rename }),
        },
      ];
    })
  );
}

export function answerText(turn: StoredTurn): string {
  const last = turn.messages.at(-1);
  // The card of a passed fix was the last word, and {@link checkLead} has what stood with it.
  return isCheck(turn.command) && changeLead(last) !== '' ? '' : messageText(last);
}

export function hasToolCall(content: unknown): boolean {
  return contentBlocks(content).some((block) => block.type === 'tool_use');
}

/** The turn holds the reader's own data, so its answer may link only to this site. */
export function sharedData(
  turn: Pick<StoredTurn, 'results' | 'personal' | 'command' | 'photo'>
): boolean {
  return (
    turn.personal === true ||
    turn.photo !== undefined ||
    (turn.results ?? []).some((result) => isRecord(result) && result.status === 'shared') ||
    commandShares(turn.command)
  );
}

/** A new question shares the reader's data when it, or anything that goes back to the model with it, does. */
export function askShares(
  before: Conversation,
  earlier: readonly { readonly personal: boolean }[],
  command: unknown,
  photo: unknown
): boolean {
  return (
    photo !== undefined ||
    commandShares(command) ||
    before.turns.some(sharedData) ||
    before.summary?.shared === true ||
    earlier.some((one) => one.personal)
  );
}

/** A /check whose findings name the reader's own things, such as bin labels. */
export function commandShares(command: unknown): boolean {
  if (!isRecord(command) || command.name !== 'check' || !Array.isArray(command.findings)) {
    return false;
  }
  return command.findings.some(
    (finding) => isRecord(finding) && Array.isArray(finding.names) && finding.names.length > 0
  );
}

/**
 * A propose_changes result after which the layout can hold the changes: the
 * app applied them, or the docs opened them in the app. Only that tool's
 * results carry an outcome.
 */
export function changedLayout(data: unknown): boolean {
  if (!isRecord(data)) return false;
  // An export card's result also reads `opened`, but it names its kind and changes nothing.
  return data.outcome === 'applied' || (data.outcome === 'opened' && data.kind === undefined);
}

/** Apply wrote the change. A result that only opened a window or the app wrote nothing yet. */
export function wroteChange(data: unknown): boolean {
  if (!isRecord(data) || data.outcome !== 'applied') return false;
  // A cutout fit that only names a smaller bin answers `applied` with each count at 0.
  return !(data.added === 0 && data.changed === 0 && data.removed === 0);
}

/** A report went out, or may have. */
export const reportWent = (data: unknown): boolean =>
  isRecord(data) && (data.outcome === 'sent' || data.outcome === 'unconfirmed');

/** The turn changed the reader's layout or sent a report, so its question asked again could do it twice. */
export function appliedChanges(turn: Pick<StoredTurn, 'results'>): boolean {
  return (turn.results ?? []).some(
    (result) =>
      isRecord(result) &&
      result.status === 'shared' &&
      (changedLayout(result.data) || reportWent(result.data))
  );
}
