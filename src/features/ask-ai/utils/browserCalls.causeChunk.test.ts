import { describe, expect, it, vi } from 'vitest';
import { prepareCalls } from './browserCalls';

// The cause read's chunk does not load, as after a deploy that removed it.
vi.mock('./causeRead', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

const t = (key: string): string => key;

describe('the cause read with a chunk that does not load', () => {
  it('is unavailable alone, and the other calls of its batch still prepare', async () => {
    const open = () => ({ id: null, name: 'Untitled', params: { width: 1, depth: 1, height: 6 } });
    const [cause, design] = await prepareCalls(
      [
        { id: 'f', name: 'find_build_cause', input: {} },
        { id: 'd', name: 'read_my_design', input: {} },
      ],
      t,
      { openDesign: open }
    );

    expect(cause).toMatchObject({ id: 'f', unavailable: true, data: null });
    expect(design).toMatchObject({ id: 'd', unavailable: false, data: { design: { open: true } } });
  });
});
