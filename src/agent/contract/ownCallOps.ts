import { OWN_CALL_HEADS } from './cutoutChanges';

const OWN_CALL_PATH = new RegExp(`^(${OWN_CALL_HEADS.join('|')})\\.`);

interface Named {
  readonly path: string;
  readonly value: unknown;
}

function changesOf(input: unknown): Named[] {
  const set = (input as { set?: unknown } | null)?.set;
  if (!Array.isArray(set)) return [];
  return set.flatMap((change: unknown) => {
    const { path, value } = (change ?? {}) as { path?: unknown; value?: unknown };
    return typeof path === 'string' ? [{ path, value }] : [];
  });
}

/** Whether a propose_cutout_changes call holds an op that propose_design_changes refuses in pockets. */
export const holdsOwnCallOps = (input: unknown): boolean =>
  changesOf(input).some(({ path }) => OWN_CALL_PATH.test(path));

/** The call that packs the pockets and resizes the bin in one card, in place of a refused fit. */
export function packCallFor(input: unknown): string | null {
  const changes = changesOf(input);
  const isFit = ({ path }: Named): boolean => path.startsWith('fit.');
  const fit = changes.findLast(isFit);
  const others = changes.filter((change) => !isFit(change));
  if (fit === undefined || others.some(({ path }) => OWN_CALL_PATH.test(path))) return null;
  const keepsTurn = (fit.value as { turn?: unknown } | null | undefined)?.turn === false;
  const pack = keepsTurn ? '{"turn":false}' : '{}';
  const beside = others.length === 0 ? '' : ', with the other changes in pockets';
  return `To pack every pocket and give the bin the size that holds them in one card, call propose_design_changes with target "open", set [] and pack ${pack}${beside}.`;
}
