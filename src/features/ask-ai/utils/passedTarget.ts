import { designOrItsSave } from '../adapter';
import type { DesignRef } from '../adapter';
import type { AskAiMode } from './askAiMode';
import { cardLayout } from './browserCalls';
import type { ChangeCallData } from './browserCalls';
import type { CopySettingsCallData } from './copySettingsCalls';
import type { ManageCallData } from './manageCalls';

interface CardData extends Partial<DesignRef> {
  readonly tool?: string;
  readonly target?: string;
  readonly layoutId?: string | null;
}

/** A copy of settings with no `fromId` takes the design that is open, so its card holds that one. */
function impliedSource(data: CardData): string | null {
  const { input, copy } = data as Partial<CopySettingsCallData>;
  const named = (input as { fromId?: unknown } | undefined)?.fromId !== undefined;
  return named ? null : (copy?.fromId ?? null);
}

/** The open design that a card is for. A new design, and an export of a layout or of saved designs, has none. */
function designOf(data: CardData): DesignRef | null {
  const { tool, target, session = null } = data;
  // The session names an unsaved source, and its id is the same for each of them.
  const implied = tool === 'copySettings' && session === null ? impliedSource(data) : null;
  const designId = data.designId ?? implied;
  if (designId === null && session === null) return null;
  const starts = tool === 'export' || tool === 'copySettings';
  return starts || (tool === 'design' && target !== 'new') ? { designId, session } : null;
}

/** The card as one for its layout, or null for a card that names none. */
function layoutCard(data: CardData): ChangeCallData | null {
  if (data.tool !== 'items') return data.layoutId === undefined ? null : (data as ChangeCallData);
  const { input, plan } = data as Partial<ManageCallData>;
  return plan?.layout === undefined ? null : { input, layoutId: plan.layout.id };
}

/** What the reader opens before the app can prepare a passed change again. Null: nothing. */
export function passedElsewhere(data: unknown, mode: AskAiMode | null): 'layout' | 'design' | null {
  if (typeof data !== 'object' || data === null) return null;
  const design = designOf(data);
  if (design !== null) return mode === 'designer' && designOrItsSave(design) ? null : 'design';
  const card = layoutCard(data);
  return card !== null && cardLayout(card) === null ? 'layout' : null;
}
