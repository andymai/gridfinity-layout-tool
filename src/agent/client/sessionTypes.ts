import type { AskCommand, FeedbackDetail, OnScreen, PlanView } from '@/agent/contract';
import type { AskOrigin } from '@/agent/contract/askFacts';
import type { Conversation, Decided, RenameTally } from './history';

export type StepKind = 'read' | 'search' | 'check' | 'plan' | 'yours' | 'change';

export interface Step {
  readonly id: string;
  readonly kind: StepKind;
  readonly state: 'running' | 'waiting' | 'done' | 'error';
  /** The label in English, as the server wrote it. */
  readonly label: string;
  /** The label as a key and its values, for a panel that translates it. */
  readonly key?: string;
  readonly vars?: Readonly<Record<string, string>>;
  /** For a change set of a stored turn: what the reader did with it, as the turn tells. */
  readonly decided?: Decided;
  readonly rename?: RenameTally;
}

/**
 * A photo that goes with one question: a JPEG as base64. It goes again with
 * each resume of its turn, and the signed turn keeps only its hash and size.
 */
export interface AskPhoto {
  readonly data: string;
  readonly width: number;
  readonly height: number;
}

/** Which panel asks: the docs site, or the app, where Ask AI can also change a layout. */
export type Door = 'docs' | 'app';

/** What the browser sends back for one call. */
export type CallResult =
  | { readonly callId: string; readonly status: 'shared'; readonly data: unknown }
  | {
      readonly callId: string;
      readonly status: 'declined' | 'unavailable' | 'outdated' | 'failed';
    };

/** A browser call as the server asked for it. */
export interface BrowserCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
  /** What the server sent beside the turn for this call's tool: the ticket to trace the turn's photo. */
  readonly ticket?: unknown;
}

/**
 * One browser call, run before the reader decides. For a read, `data` is
 * exactly what Allow sends. For a change, `data` is what the panel previews,
 * and Apply sends what the host's `apply` returns.
 */
export interface PreparedCall {
  readonly id: string;
  /** A read of the reader's data (the default), or a change to their layout. */
  readonly kind?: 'read' | 'change';
  readonly title: string;
  /** The text that the model would read, shown in the panel before the reader allows it. */
  readonly preview: string | null;
  readonly data: unknown;
  readonly unavailable: boolean;
  readonly settled?: unknown;
  /**
   * The server asked for a tool that this version of the app does not have. The
   * reader has nothing to decide, so it goes back at once.
   */
  readonly outdated?: true;
  /**
   * Set on the change that Apply runs when the reader took the second way that
   * its card offered, such as a new design that goes into the open design.
   */
  readonly alternative?: true;
  /** A JPEG, base64, that `data` names by its hash: it goes with the resumes of its own turn only. */
  readonly picture?: string;
}

/** Browser calls that wait for the reader to allow or decline them. */
export interface ReaderRequest {
  /** The server's signed envelope, sent back as it came. */
  readonly pending: unknown;
  /** The turn's messages so far, kept for the turn once it ends. */
  readonly messages: readonly unknown[];
  calls: PreparedCall[];
  state: 'loading' | 'asking' | 'sending';
  /** The card of a {@link PassedChange}, which no request to the server follows. */
  readonly review?: true;
}

/** A change whose card a new question passed. The reader can review it again, in this page only. */
export interface PassedChange {
  /** As the server asked for it, so a review prepares it on the work as it is then. */
  readonly call: BrowserCall;
  readonly title: string;
  /** What its card held, which names the layout or the design that it is for. */
  readonly data: unknown;
  /** Why the last review could not apply it, in the words of the app; null when it failed. */
  readonly problem?: string | null;
  /** The last Apply saved some of its designs before it stopped, so a second one would double them. */
  readonly partly?: true;
}

/** Why an answer stopped or failed. Each panel words it in its own language. */
export type NoticeCode =
  | 'refusal'
  | 'truncated'
  /** The answer ended with no text, for example after the turn ran out of steps. */
  | 'unfinished'
  | 'resting'
  /** This reader used the questions of one day. */
  | 'dailyLimit'
  /** The account has too few credits for the level of the question. */
  | 'noCredits'
  /** Deep answers Supporters only. */
  | 'supportersOnly'
  /** The allowance of a Supporter ran out while the turn went on. Retry goes on from there. */
  | 'allowanceUsed'
  /** The same for an allowance that gets no more. Retry asks the question again, so a free one can answer. */
  | 'allowanceOver'
  | 'rateLimited'
  | 'tooLong'
  | 'busy'
  | 'unavailable'
  | 'expired'
  | 'failed'
  | 'serverFailed'
  /** Changes applied, and the answer after them failed; Retry asks for the answer alone. */
  | 'appliedRetry'
  /** Changes applied, and the answer after them cannot come back. */
  | 'appliedNoAnswer'
  /** The server could not use the chat's earlier messages, so the answer starts a new chat. */
  | 'earlierDropped';

/** As `AskedPart` of askAiEntry.ts. The module boundaries let neither import the other. */
export interface AskedPart {
  readonly session: number;
  readonly key: string;
}

/** The level that a question asks for, in a panel with levels. */
export interface AskLevel {
  readonly level: 'quick' | 'standard' | 'deep';
  /** The credits that the panel showed as the price of this question. Absent: only a free question goes. */
  readonly credits?: number;
  /** The reader pressed for more effort on the answer of Quick. */
  readonly stepUp?: true;
  /** For the trace: how the chat got its level. Absent for a chat from before levels, or one opened again. */
  readonly start?: 'quick' | 'standard' | 'picked';
  /** The panel said before the question that Quick answers it in place of Standard. */
  readonly told?: true;
}

/**
 * The level that answered. `stepUp`: why Standard took the question over from
 * Quick. `lowered`: the question asked for Deep, and the allowance of the
 * Supporter held too little for it. `until`: when it covers Deep again.
 */
export interface AnswerLevel {
  readonly on: 'quick' | 'standard' | 'deep';
  readonly stepUp?: string;
  readonly lowered?: { readonly from: 'deep'; readonly until?: string };
}

export interface Exchange {
  readonly id: number;
  readonly question: string;
  /** Where the reader asked it, as the page value sent with it. */
  readonly page: string;
  /** The task command that it carries, so Retry asks it the same way. */
  readonly command?: AskCommand;
  /** The photo that it carries, in this page only, so a resume and Retry send it again. */
  readonly photo?: AskPhoto;
  read?: { readonly name: string; readonly data: unknown };
  /** The part of the model that it was asked at, in this page only, so Retry is about the same part. */
  askedAt?: AskedPart;
  /** How it started, in this page only, for its trace. */
  origin?: AskOrigin;
  /** The level that it asked for, in this page only. */
  asked?: AskLevel;
  level?: AnswerLevel;
  /** Its turn had a photo that a reload did not keep, so Retry cannot ask it the same way. */
  readonly photoGone?: true;
  text: string;
  /** What a /check found, as the model says it with the fix that it offers. */
  lead?: string;
  thinking: string;
  steps: Step[];
  /** The plans that the answer draws, by handle. */
  plans: Record<string, PlanView>;
  /** asking: the turn waits for the reader to allow a read of their data. */
  status: 'waiting' | 'streaming' | 'asking' | 'done' | 'stopped' | 'error';
  request: ReaderRequest | null;
  /** Null once the reader decided on it in a review. */
  passed?: PassedChange | null;
  /** The turn holds the reader's own data, so its answer may link only to this site. */
  personal: boolean;
  notice: NoticeCode | null;
  /** With the notice `allowanceUsed`: when the allowance covers the rest of the turn, in epoch ms. */
  moreAt?: number;
  /** The reader applied changes or sent a report in this exchange, so asking its question again could repeat them. */
  applied: boolean;
  /** Apply wrote a change from it in this page. A restored exchange never has it. */
  appliedHere?: true;
  /** A report went out from it in this page, or may have. A restored exchange never has it. */
  reported?: true;
  /** Retry sent it again, which its trace records. */
  retried?: true;
  /** The app gave the answer itself, so the server has no turn of it and a reload drops it. */
  readonly local?: true;
  /** The questions of this UTC day on this device, this one included, when the host counts them. */
  askedToday?: number;
  traceId: string | null;
  feedback: 1 | -1 | null;
  /** The credits that the answer used. */
  paid?: number;
  /** The credits that a thumbs down gave back, in this page only. 0: the account had all of its month. */
  creditsBack?: number;
  stored: boolean;
}

/**
 * A resume whose changes applied but whose answer failed, or that the allowance
 * did not cover, kept so that Retry can send it again without applying or
 * asking anything again.
 */
export interface HeldResume {
  readonly pending: unknown;
  readonly results: readonly CallResult[];
  readonly messages: readonly unknown[];
}

/** Why Ask AI takes no question, and until when, as the server said it. */
export interface Rest {
  /** This reader used the questions of one day. False: all readers wait for the next day. */
  readonly own: boolean;
  /** The questions that one reader gets in a day, with `own`. */
  readonly limit: number | null;
  /** When Ask AI takes a question again, in epoch ms. Null: the server gave no time. */
  readonly backAt: number | null;
}

/** The free questions that this reader still has today, as the server counts them. */
export interface FreeLeft {
  readonly standard: number;
  readonly quick: number;
  /** When both levels have all of their questions again, in epoch ms. */
  readonly until: number;
  /** Standard has none because of the reader's network, and not because of their account. */
  readonly network?: true;
}

/** What the session writes. A panel may hold it in a reactive object of its own. */
export interface SessionState {
  resting: boolean;
  /** The detail of `resting`, from the last refusal. */
  rest?: Rest | null;
  /** How full the chat is, from 0 to 1, by the server's last count. Null before the first answer. */
  fill: number | null;
  /** The server is condensing the earlier messages into a summary. */
  compacting: boolean;
  /** The exchanges that the summary stands for, kept on the device for display only. */
  earlier: Exchange[];
  exchanges: Exchange[];
}

export interface SessionHost {
  /** Absent for the docs panel. */
  readonly door?: Door;
  readonly state: SessionState;
  /** Called after each change to the state, for a panel that does not track writes itself. */
  readonly changed: () => void;
  readonly endpoint: string;
  /** The sessionStorage key of this panel's chat. */
  readonly storageKey: string;
  readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> | null;
  /** Called with a chat each time it changes, for a host that keeps a history. A chat that only opens did not change. */
  readonly kept?: (conversation: Conversation) => void;
  /** Called with the count of the summary and turns that the server could not verify, which the chat loses. */
  readonly dropped?: (count: number) => void;
  /** Called when a turn ends in an error that the reader did not cause, with no answer that the chat keeps. */
  readonly lost?: (error: Error) => void;
  readonly settings: () => { readonly analytics: boolean; readonly locale: string };
  /** Counts a new question, not a Retry, and gives the count of the day. */
  readonly countQuestion?: () => number;
  /** What the tool on screen shows, with no content. Absent for the docs panel. */
  readonly onScreen?: () => OnScreen | undefined;
  readonly firstRead?: (page: string) => string | null;
  /** The level for a question. Null, or absent for the docs panel: the server's own model answers. */
  readonly levelFor?: (
    asked: Pick<Exchange, 'page' | 'photo'>,
    moreEffort: boolean
  ) => AskLevel | null;
  /** Called when the server names the level of an answer, and again when that level changes. */
  readonly leveled?: (asked: AskLevel, level: AnswerLevel) => void;
  /** Called when the server counted a question, with what the reader has left. */
  readonly counted?: (left: FreeLeft) => void;
  /** Called with the body of a refusal and of the end of an answer, which name the reader's Supporter time. */
  readonly said?: (body: unknown) => void;
  /**
   * The account of the reader, or null for none. Undefined: not known yet. What the server says
   * to `said` is dropped when the account is another one than at the start of the request.
   */
  readonly account?: () => string | null | undefined;
  /**
   * Runs each call in the browser. It must resolve, with a call marked
   * unavailable when it cannot run. The signal aborts on Stop and on another chat.
   */
  readonly prepareCalls: (
    calls: readonly BrowserCall[],
    signal: AbortSignal
  ) => Promise<PreparedCall[]>;
  /**
   * Applies a change that the reader approved, and gives the data that goes
   * back. The signal aborts when the reader stops the answer or opens another
   * chat, which ends any wait for that data.
   */
  readonly apply?: (call: PreparedCall, signal: AbortSignal) => Promise<unknown>;
  /** Called when `apply` throws, which the model hears of only as a failure. */
  readonly applyFailed?: (error: Error) => void;
  /** Called once for each answered request, with what each call sends back. */
  readonly answered?: (calls: readonly PreparedCall[], results: readonly CallResult[]) => void;
  /** Whether the app still shows the layout or the design that a passed change is for. */
  readonly stillFor?: (change: PassedChange) => boolean;
  /** The step label of a call that the reader did not allow. */
  readonly declinedLabel: (call: PreparedCall) => string;
  readonly newId: () => string;
}

/**
 * The reader's answer to a request. Reads and changes each take their own
 * yes, so Apply on a change never shares the reader's data with the model.
 * A kind without a yes goes back declined.
 */
/**
 * How a compaction ended. `none`: the chat had nothing to condense. `ended`: Stop, New chat, a
 * restart or a resting server ended it, and the panel shows that by itself. After any other end
 * but `done`, nothing else tells the reader, so the panel must.
 */
export type CompactEnd =
  | 'done'
  | 'none'
  | 'ended'
  | 'failed'
  | 'busy'
  | 'limited'
  | 'unavailable'
  | 'serverFailed';

export interface RequestAnswer {
  /** Allow: send the reads that the panel showed. */
  readonly reads?: boolean;
  /**
   * Apply: apply the changes, and send what the host's `apply` returns.
   * `alternative` applies them the second way that the card offered.
   */
  readonly changes?: boolean | 'alternative';
}

export interface Session {
  /** Shows the chat that this tab kept, when the panel shows none yet. */
  restore(): void;
  /**
   * A command from the app panel's menu rides with its question and comes back signed in the turn. A photo goes with it too.
   * `askedAt` stays with the exchange, for the host's reads.
   * False when no exchange took the question: an empty one, one while another runs, or one that Stop or New chat ended during its compaction.
   */
  ask(
    question: string,
    page: string,
    command?: AskCommand,
    photo?: AskPhoto,
    askedAt?: AskedPart,
    origin?: AskOrigin
  ): Promise<boolean>;
  /**
   * Shows a question with an answer that the app gives itself. No request goes out. A card that
   * waits for the reader stays open. False while an answer runs.
   */
  answerHere(question: string, page: string, text: string): boolean;
  answerRequest(target: Exchange, answer: RequestAnswer): Promise<void>;
  /** Prepares a passed change again and shows its card. Nothing while an answer runs or a card waits. */
  review(target: Exchange): Promise<void>;
  stop(): void;
  /**
   * Asks the last question again, or goes on with its unanswered request.
   * `refresh` reads a command's facts again first, such as the findings of a
   * check, because the app can change after the first ask. When it resolves
   * null, nothing is asked and the answer stays.
   * With `moreEffort` it asks Standard. When that try gives no answer, the old
   * answer comes back, and this resolves with the reason.
   */
  retry(
    page: string,
    refresh?: (command: AskCommand) => Promise<AskCommand | null>,
    moreEffort?: boolean
  ): Promise<NoticeCode | null>;
  newChat(): void;
  /** Shows another chat in place of this one, such as one from a history, and goes on with it. */
  open(conversation: Conversation): void;
  /** The id of the chat that it shows, which a history knows it by. */
  chatId(): string;
  /** Condenses all but the last few questions and answers into one summary that the server writes. */
  compact(focus?: string): Promise<CompactEnd>;
  /** The chat has questions and answers that compaction would condense. */
  canCompact(): boolean;
  /** With a detail: why the thumb went down, which goes only after that thumb. */
  /** Resolves true when the server took the thumb, or its reason and note. */
  sendFeedback(target: Exchange, value: 1 | -1, detail?: FeedbackDetail): Promise<boolean>;
  busy(): boolean;
}
