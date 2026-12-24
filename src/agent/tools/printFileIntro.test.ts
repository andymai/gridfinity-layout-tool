import { describe, expect, it } from 'vitest';
import { printFileIntro } from './printFileIntro';

describe('printFileIntro', () => {
  it('offers a link that expires from a hosted server', () => {
    const text = printFileIntro('STL file', {}, 'the file', 'bin');
    expect(text).toContain('download link');
    expect(text).toContain('24 hours');
  });

  it('offers a path, and no link or expiry, for a file on this computer', () => {
    const text = printFileIntro('STL file', { printFilesOnDisk: true }, 'the file', 'bin');
    expect(text).toContain('path');
    expect(text).not.toMatch(/link|hours/);
  });
});
