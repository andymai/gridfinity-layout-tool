import { describe, expect, it } from 'vitest';
import { JUDGE_INSTRUCTIONS } from './judge';

describe('JUDGE_INSTRUCTIONS', () => {
  it('accepts marked general printing practice without a source', () => {
    expect(JUDGE_INSTRUCTIONS).toMatch(/common 3D-printing practice/);
    expect(JUDGE_INSTRUCTIONS).toMatch(/marks that advice as general practice/);
    expect(JUDGE_INSTRUCTIONS).toMatch(/such advice needs no source/);
  });

  it('still requires a source for claims about the app', () => {
    expect(JUDGE_INSTRUCTIONS).toMatch(/A claim about the app itself still needs one/);
    expect(JUDGE_INSTRUCTIONS).toMatch(
      /general practice that is not marked as such is unsupported/
    );
  });
});
