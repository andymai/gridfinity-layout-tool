import type { PlanView } from '@/agent/contract';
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
  /** Kept in this tab only, so the thumbs work after a reload; never sent back. */
  readonly traceId?: string;
  /** The plans the answer draws, by handle. Kept in this tab only; never sent back. */
  readonly plans?: Readonly<Record<string, PlanView>>;
}

export interface Conversation {
  readonly sessionId: string;
  readonly turns: readonly StoredTurn[];
}

// The server's MAX_TURNS: it refuses a request with more.
export const MAX_TURNS = 8;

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
    value.stashed.every(isStashedBin)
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

function isTurn(value: unknown): value is StoredTurn {
  return (
    isRecord(value) &&
    typeof value.question === 'string' &&
    typeof value.page === 'string' &&
    typeof value.locale === 'string' &&
    typeof value.signature === 'string' &&
    Array.isArray(value.messages) &&
    (value.results === undefined || Array.isArray(value.results)) &&
    (value.command === undefined || isRecord(value.command)) &&
    (value.traceId === undefined || typeof value.traceId === 'string') &&
    (value.plans === undefined || isRecord(value.plans))
  );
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
  const stored = readStored(storage, key);
  if (isRecord(stored) && typeof stored.sessionId === 'string' && Array.isArray(stored.turns))
    return { sessionId: stored.sessionId, turns: stored.turns.filter(isTurn).map(withValidPlans) };
  return newConversation(newId);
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
  return { ...conversation, turns: [...conversation.turns, turn].slice(-MAX_TURNS) };
}

export function withoutLastTurn(conversation: Conversation): Conversation {
  return { ...conversation, turns: conversation.turns.slice(0, -1) };
}

function contentBlocks(content: unknown): Record<string, unknown>[] {
  return Array.isArray(content) ? content.filter(isRecord) : [];
}

export function messageText(content: unknown): string {
  return contentBlocks(content)
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
    )
    .join('');
}

/** The change sets that a stored turn proposed, so a reload can show what became of each. */
export function changeCalls(turn: Pick<StoredTurn, 'messages'>): { id: string; summary: string }[] {
  return turn.messages.flatMap((content) =>
    contentBlocks(content).flatMap((block) => {
      if (block.type !== 'tool_use' || block.name !== 'propose_changes') return [];
      if (typeof block.id !== 'string') return [];
      const summary = isRecord(block.input) ? block.input.summary : undefined;
      return [{ id: block.id, summary: typeof summary === 'string' ? summary : '' }];
    })
  );
}

export function answerText(turn: StoredTurn): string {
  return messageText(turn.messages.at(-1));
}

export function hasToolCall(content: unknown): boolean {
  return contentBlocks(content).some((block) => block.type === 'tool_use');
}

/** The turn holds the reader's own data, so its answer may link only to this site. */
export function sharedData(turn: Pick<StoredTurn, 'results' | 'command'>): boolean {
  return (
    (turn.results ?? []).some((result) => isRecord(result) && result.status === 'shared') ||
    commandShares(turn.command)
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
  return isRecord(data) && (data.outcome === 'applied' || data.outcome === 'opened');
}

/** The turn changed the reader's layout, so its question asked again could change it twice. */
export function appliedChanges(turn: Pick<StoredTurn, 'results'>): boolean {
  return (turn.results ?? []).some(
    (result) => isRecord(result) && result.status === 'shared' && changedLayout(result.data)
  );
}
