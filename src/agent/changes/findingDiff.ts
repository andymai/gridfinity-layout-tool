import type { MemberedFinding } from '@/agent/contract';

// A whole row moved as one keeps its gaps, up to the float noise of the move.
const NOISE_MM = 1e-6;

const keyOf = (one: MemberedFinding): string => `${one.finding.code}\u0000${one.finding.key ?? ''}`;

/**
 * The findings of `after` that `before` did not have: a member that is new in
 * its code, a member whose margin shrank, or a code and key that is new. The
 * counts alone cannot tell, as one fixed and one new member keep the count.
 */
export function addedFindings(
  before: readonly MemberedFinding[],
  after: readonly MemberedFinding[]
): MemberedFinding[] {
  const had = new Map<string, Map<string, number | undefined>>();
  for (const one of before) {
    const members = had.get(keyOf(one)) ?? new Map<string, number | undefined>();
    for (const member of one.members) {
      const was = members.get(member.id);
      const mm =
        was === undefined ? member.mm : member.mm === undefined ? was : Math.min(was, member.mm);
      members.set(member.id, mm);
    }
    had.set(keyOf(one), members);
  }
  return after.filter((one) => {
    const members = had.get(keyOf(one));
    if (members === undefined) return true;
    return one.members.some((member) => {
      if (!members.has(member.id)) return true;
      const was = members.get(member.id);
      return was !== undefined && member.mm !== undefined && member.mm < was - NOISE_MM;
    });
  });
}
