import type { Conversation } from '@/agent/client/history';
import { requestTitle, titleTurn } from '@/agent/client/title';

import { ASK_AI_ENDPOINT } from '../constants';
import { claimTitle, renameChat } from './chatHistory';

// The entries that this page tried: each save of a chat would else read the history for its claim.
const tried = new Set<string>();

/**
 * Gives a saved chat a short title from the server, one time. The claim is in
 * the history, so a reload or another tab does not ask again.
 */
export async function nameChat(entry: string, conversation: Conversation): Promise<void> {
  if (tried.has(entry) || titleTurn(conversation) === null) return;
  tried.add(entry);
  if (!(await claimTitle(entry))) return;
  const title = await requestTitle({ endpoint: ASK_AI_ENDPOINT, door: 'app', chat: conversation });
  if (title !== null) await renameChat(entry, title);
}
