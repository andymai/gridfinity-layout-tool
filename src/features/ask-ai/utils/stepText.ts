import type { Step, StepKind } from '@/agent/client/session';
import type { TFunction } from '@/i18n';
import { startOfSentence, unitList } from './listFormat';

/** A step in the reader's language, or the server's English label when the panel has no text for it. */
export function stepText(step: Step, t: TFunction): string {
  if (step.key === undefined) return step.label;
  const key = `askAi.step.${step.key}`;
  const text = t(`askAi.step.${step.key}`, step.vars);
  return text === key ? step.label : text;
}

type Did =
  | Exclude<StepKind, 'read' | 'search'>
  | 'docs'
  | 'settings'
  | 'design'
  | 'baseplate'
  | 'photo'
  | 'seen';

const DONE: Record<Exclude<Did, 'docs'>, string> = {
  check: 'askAi.did.check',
  plan: 'askAi.did.plan',
  yours: 'askAi.did.yours',
  settings: 'askAi.did.settings',
  design: 'askAi.did.design',
  baseplate: 'askAi.did.baseplate',
  photo: 'askAi.did.photo',
  seen: 'askAi.did.seen',
  change: 'askAi.did.change',
};

// A read of the reader's data says what it read, by the step's key.
const YOURS: Readonly<Record<string, Did>> = {
  readSettings: 'settings',
  listDesigns: 'design',
  readDesign: 'design',
  readCutouts: 'design',
  findBuildCause: 'design',
  seePreview: 'design',
  readBaseplate: 'baseplate',
  readPhotoOutlines: 'photo',
  seePhoto: 'seen',
};

function didOf(step: Step): Did {
  if (step.kind === 'read' || step.kind === 'search') return 'docs';
  if (step.kind === 'yours' && step.key !== undefined) return YOURS[step.key] ?? 'yours';
  return step.kind;
}

/**
 * What Ask AI did, in one line such as "Searched the docs, checked the
 * drawer, planned it": each kind once, in the order it first did it. Searches
 * and page reads are both the docs.
 */
export function stepSentence(steps: readonly Step[], t: TFunction, locale: string): string {
  const did: Did[] = [];
  let searched = false;
  let failed = 0;
  for (const step of steps) {
    if (step.state === 'error') failed++;
    if (step.state !== 'done') continue;
    const kind = didOf(step);
    if (step.kind === 'search') searched = true;
    if (!did.includes(kind)) did.push(kind);
  }
  const parts = did.map((kind) =>
    kind === 'docs' ? t(searched ? 'askAi.did.search' : 'askAi.did.read') : t(DONE[kind])
  );
  if (failed > 0) parts.push(t('askAi.count.failed', { count: failed }));
  return startOfSentence(unitList(locale).format(parts), locale);
}
