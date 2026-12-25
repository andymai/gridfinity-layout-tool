import { OWN_CALL_HEADS } from './cutoutChanges';

const OWN_CALL_PATH = new RegExp(`^(${OWN_CALL_HEADS.join('|')})\\.`);

function pathsOf(input: unknown): string[] {
  const set = (input as { set?: unknown } | null)?.set;
  if (!Array.isArray(set)) return [];
  return set.flatMap((change: unknown) => {
    const path = (change as { path?: unknown } | null)?.path;
    return typeof path === 'string' ? [path] : [];
  });
}

/** Whether a propose_cutout_changes call holds an op that propose_design_changes refuses in pockets. */
export const holdsOwnCallOps = (input: unknown): boolean =>
  pathsOf(input).some((path) => OWN_CALL_PATH.test(path));

/** The call that packs the pockets and resizes the bin in one card, in place of a refused fit. */
export function packCallFor(input: unknown): string | null {
  const paths = pathsOf(input);
  const isFit = (path: string): boolean => path.startsWith('fit.');
  const others = paths.filter((path) => !isFit(path));
  if (others.length === paths.length || others.some((path) => OWN_CALL_PATH.test(path)))
    return null;
  const beside = others.length === 0 ? '' : ', with the other changes in pockets';
  return `To pack every pocket and give the bin the size that holds them in one card, call propose_design_changes with target "open", set [] and pack {}${beside}.`;
}
