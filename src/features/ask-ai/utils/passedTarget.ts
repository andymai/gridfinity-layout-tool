import { designShown } from '../adapter';
import type { DesignRef } from '../adapter';
import type { AskAiMode } from './askAiMode';
import { cardLayout } from './browserCalls';
import type { ChangeCallData } from './browserCalls';

interface CardData extends Partial<DesignRef> {
  readonly tool?: string;
  readonly target?: string;
  readonly layoutId?: string | null;
}

/** The open design that a card is for. A new design, and an export of a layout or of saved designs, has none. */
function designOf({ tool, target, designId = null, session = null }: CardData): DesignRef | null {
  if (designId === null && session === null) return null;
  const starts = tool === 'export' || tool === 'copySettings';
  return starts || (tool === 'design' && target !== 'new') ? { designId, session } : null;
}

/** What the reader opens before the app can prepare a passed change again. Null: nothing. */
export function passedElsewhere(data: unknown, mode: AskAiMode | null): 'layout' | 'design' | null {
  if (typeof data !== 'object' || data === null) return null;
  const design = designOf(data);
  if (design !== null) return mode === 'designer' && designShown(design) ? null : 'design';
  if ((data as CardData).layoutId === undefined) return null;
  return cardLayout(data as ChangeCallData) === null ? 'layout' : null;
}
