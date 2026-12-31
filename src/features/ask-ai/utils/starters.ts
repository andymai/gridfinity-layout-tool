import type { CheckFinding } from '@/agent/contract';
import type { StarterId } from '@/agent/contract/askFacts';
import type { AskAiSituation } from '../adapter';
import type { AskAiMode } from './askAiMode';

/** What the tool's checks found that a change of Ask AI can fix. */
export interface Fixes {
  readonly count: number;
  readonly of: 'pockets' | 'problems';
}

export interface Starter {
  readonly id: StarterId;
  readonly key: string;
  readonly count?: number;
  /** The command that carries the text, for the starter that needs the findings of the tool. */
  readonly command?: '/check';
}

export type DocsLinkId = keyof typeof DOCS_LINKS;

export interface StarterSet {
  readonly requests: readonly Starter[];
  readonly docs: readonly DocsLinkId[];
}

export const SHOWN = 3;
// One place stays for a page of the docs, which answers a how-to at no cost.
const REQUESTS = 2;

export const DOCS_LINKS = {
  printBed: {
    key: 'askAi.docs.printBed',
    href: '/docs/baseplates/splitting#set-your-print-bed-size',
  },
  drawerFit: {
    key: 'askAi.docs.drawerFit',
    href: '/docs/layouts/drawer-setup#fit-the-grid-to-a-measured-drawer',
  },
  margin: {
    key: 'askAi.docs.margin',
    href: '/docs/layouts/drawer-setup#use-the-margin-around-the-grid',
  },
  trace: { key: 'askAi.docs.trace', href: '/docs/cutouts/photo-trace' },
  specialBins: { key: 'askAi.docs.specialBins', href: '/docs/designer/special-bins' },
  arrange: { key: 'askAi.docs.arrange', href: '/docs/cutouts/arranging' },
  binBuild: {
    key: 'askAi.docs.binBuild',
    href: '/docs/concepts/preview-and-export#the-preview-says-the-model-failed',
  },
  split: { key: 'askAi.docs.split', href: '/docs/baseplates/splitting' },
  join: { key: 'askAi.docs.join', href: '/docs/baseplates/splitting#lock-the-pieces-together' },
  magnets: {
    key: 'askAi.docs.magnets',
    href: '/docs/baseplates/magnets-and-screws#choose-what-to-hold',
  },
  plateBuild: {
    key: 'askAi.docs.plateBuild',
    href: '/docs/baseplates/basics#the-preview-stays-empty-or-shows-an-error',
  },
} as const;

const KEYS: Readonly<Record<Exclude<StarterId, 'fix'>, string>> = {
  fixBin: 'askAi.problem.binBuild',
  fixPlate: 'askAi.problem.plateBuild',
  fill: 'askAi.starter.fill',
  fillRest: 'askAi.starter.fillRest',
  add: 'askAi.starter.add',
  stash: 'askAi.starter.stash',
  plan: 'askAi.starter.plan',
  scoop: 'askAi.starter.designer.scoop',
  compartments: 'askAi.starter.designer.compartments',
  labelTab: 'askAi.starter.designer.labelTab',
  toolSet: 'askAi.starter.designer.toolSet',
  newBin: 'askAi.starter.designer.newBin',
  pack: 'askAi.starter.designer.pack',
  fingerAccess: 'askAi.starter.designer.fingerAccess',
  spacePockets: 'askAi.starter.designer.spacePockets',
  looserFit: 'askAi.starter.designer.looserFit',
  joinPieces: 'askAi.starter.baseplate.joinPieces',
  magnets: 'askAi.starter.baseplate.addMagnets',
  eco: 'askAi.starter.baseplate.eco',
};

const FIX_KEYS: Readonly<Record<AskAiMode, string>> = {
  layout: 'askAi.starter.fix.layout',
  designer: 'askAi.starter.fix.designer',
  baseplate: 'askAi.starter.fix.baseplate',
};

const NO_READ: ReadonlySet<StarterId> = new Set(['plan', 'newBin']);

export const needsRead = (id: StarterId): boolean => !NO_READ.has(id);

interface Offer {
  readonly requests: readonly StarterId[];
  readonly docs: readonly DocsLinkId[];
}

const OFFERS: Readonly<
  Record<AskAiMode, { readonly default: Offer } & Partial<Record<AskAiSituation, Offer>>>
> = {
  layout: {
    default: { requests: ['fix', 'fillRest', 'add'], docs: ['margin', 'printBed'] },
    empty: { requests: ['fix', 'fill', 'add'], docs: ['drawerFit', 'printBed'] },
    stash: { requests: ['stash', 'fix', 'add'], docs: ['margin', 'printBed'] },
    other: { requests: ['plan'], docs: ['drawerFit', 'printBed'] },
  },
  designer: {
    default: {
      requests: ['fix', 'scoop', 'compartments', 'labelTab', 'toolSet'],
      docs: ['trace', 'specialBins', 'arrange'],
    },
    pockets: {
      requests: ['fix', 'pack', 'fingerAccess', 'spacePockets', 'looserFit'],
      docs: ['trace', 'arrange'],
    },
    failed: { requests: ['fixBin'], docs: ['binBuild', 'specialBins'] },
    other: { requests: ['newBin'], docs: ['trace', 'specialBins'] },
  },
  baseplate: {
    default: { requests: ['fix', 'magnets', 'eco'], docs: ['split', 'magnets', 'join'] },
    split: {
      requests: ['fix', 'joinPieces', 'magnets', 'eco'],
      docs: ['split', 'join', 'magnets'],
    },
    failed: { requests: ['fixPlate'], docs: ['plateBuild', 'split'] },
    other: { requests: [], docs: ['split', 'magnets', 'join'] },
  },
};

// Facts about the work, or a choice of the reader, that no change has to clear.
const NO_FAULT: ReadonlySet<CheckFinding['code']> = new Set([
  'binsInStash',
  'binsSplitForBed',
  'binHeightNonStandard',
  'needsSplit',
  'pocketsUnchecked',
  'pocketsTooMany',
]);

export function fixesOf(findings: readonly CheckFinding[]): Fixes | null {
  const faults = findings.filter(({ code }) => !NO_FAULT.has(code));
  if (faults.length === 0) return null;
  return {
    count: faults.length,
    of: faults.every(({ code }) => code.startsWith('pocket')) ? 'pockets' : 'problems',
  };
}

function starterOf(id: StarterId, mode: AskAiMode, fixes: Fixes | null): Starter | null {
  if (id !== 'fix') return { id, key: KEYS[id] };
  if (fixes === null) return null;
  const key = fixes.of === 'pockets' ? 'askAi.starter.fix.pockets' : FIX_KEYS[mode];
  return { id, key, count: fixes.count, command: '/check' };
}

/**
 * What a new chat offers: up to two requests that change the work, and pages of the docs in the
 * places that are left. `unfit` holds the starters whose change the work has already.
 */
export function startersFor(
  mode: AskAiMode,
  situation: AskAiSituation,
  unfit: ReadonlySet<string>,
  fixes: Fixes | null
): StarterSet {
  const offer = OFFERS[mode][situation] ?? OFFERS[mode].default;
  const requests = offer.requests
    .filter((id) => !unfit.has(id))
    .flatMap((id) => starterOf(id, mode, fixes) ?? [])
    .slice(0, REQUESTS);
  return { requests, docs: offer.docs.slice(0, SHOWN - requests.length) };
}
