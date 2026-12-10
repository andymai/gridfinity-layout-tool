import { describe, expect, it } from 'vitest';
import { proposeChangesInput } from './changes';
import { mcpProposeChangesInput, storedProposal } from './proposals';

const link = { op: 'updateBin', bin: { id: 'a' }, set: { design: 'design_1' } };
const taller = { op: 'updateBin', bin: { id: 'a' }, set: { height: 4 } };

describe('a design link in a layout change', () => {
  it('is for the app alone, which holds the designs of the reader', () => {
    expect(proposeChangesInput.safeParse({ summary: 'Link', ops: [link] }).success).toBe(true);
  });

  it('is in no proposal of an assistant, which reads no design of this device', () => {
    const input = (op: unknown) => ({ layoutId: 'desk', summary: 'Link', ops: [op] });
    expect(mcpProposeChangesInput.safeParse(input(taller)).success).toBe(true);
    expect(mcpProposeChangesInput.safeParse(input(link)).success).toBe(false);
  });

  it('is in no proposal that the app takes from the account', () => {
    const stored = (op: unknown) => ({
      id: 'p1',
      name: 'Desk',
      status: 'pending',
      createdAt: 1,
      kind: 'layout',
      changeSet: { v: 1, layoutId: 'desk', baseRev: 'r1', summary: 'Link', ops: [op] },
    });
    const plain = storedProposal.safeParse(stored(taller));
    // The fixture must be a proposal that the app takes, or the refusal below proves nothing.
    expect(plain.success, JSON.stringify(plain.error?.issues)).toBe(true);
    expect(storedProposal.safeParse(stored(link)).success).toBe(false);
  });
});
