import { clientToolsFor } from './clientTools.js';
import { compactTurn } from './compact.js';
import type { TurnFields } from './history.js';
import type { Door, ToolRunner } from './tools.js';

/**
 * What the server signs for a finished turn. The app door's copy is compact,
 * and the panel stores the messages that the done event carries for it.
 */
export function signedCopy(turn: TurnFields, door: Door, run: ToolRunner): TurnFields {
  if (door !== 'app') return turn;
  const { question, page, locale, command, photo, onScreen, v, tokens } = turn;
  return {
    question,
    page,
    locale,
    ...(command === undefined ? {} : { command }),
    ...(photo === undefined ? {} : { photo }),
    ...(onScreen === undefined ? {} : { onScreen }),
    ...(v === undefined ? {} : { v }),
    ...compactTurn(turn, run, clientToolsFor(door)),
    ...(tokens === undefined ? {} : { tokens }),
  };
}
