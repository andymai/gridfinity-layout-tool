import type Anthropic from '@anthropic-ai/sdk';
import type { Door } from './tools.js';

export type Effort = NonNullable<Anthropic.Beta.BetaOutputConfig['effort']>;
type Fallbacks = Anthropic.Beta.MessageCreateParams['fallbacks'];

/** A model that answers Ask AI, with the request parts that depend on it. */
export interface AskModel {
  readonly id: string;
  /**
   * The app door decides changes, so it thinks harder. Each request of a door
   * keeps one level: a new level starts a new messages cache, so a resume at
   * another level than its ask writes the whole chat again.
   */
  readonly effort: Readonly<Record<Door, Effort>>;
  /** What answers a question, or writes a summary, that the model declines. */
  readonly fallbacks: { readonly chat?: Fallbacks; readonly summary?: Fallbacks };
}

const EFFORT = { docs: 'medium', app: 'high' } as const;

export const SONNET: AskModel = {
  id: 'claude-sonnet-5-6',
  effort: EFFORT,
  fallbacks: {
    // The API's own choice can be Sonnet 5, which takes no system message
    // inside the chat, and each question carries one.
    chat: [{ model: 'claude-sonnet-5-5' }],
    summary: 'default',
  },
};

/** The API has no fallback for Haiku 5.5, and answers a list of models with a 400. */
export const HAIKU: AskModel = { id: 'claude-haiku-5-5', effort: EFFORT, fallbacks: {} };

export const SONNET_FROM = new Date('2027-01-12T00:00:00Z');

/**
 * The one choice of the model. A request makes it once and keeps it for each
 * of its rounds, because another model starts a new prompt cache. The docs
 * door stays on Sonnet, which answers docs questions clearly better.
 */
export function askModel(door: Door, now: Date = new Date()): AskModel {
  return door === 'app' && now < SONNET_FROM ? HAIKU : SONNET;
}

/** The eval compares models that production does not ask. */
export function modelNamed(id: string): AskModel {
  const known = [SONNET, HAIKU].find((model) => model.id === id);
  return known ?? { id, effort: EFFORT, fallbacks: { chat: 'default', summary: 'default' } };
}
