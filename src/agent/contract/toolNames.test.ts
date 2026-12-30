import { describe, expect, it } from 'vitest';
import * as toolNames from './toolNames';
import source from './toolNames.ts?raw';

describe('the names of the change tools', () => {
  it('has each name in the list one time', () => {
    const { CHANGE_TOOL_NAMES, ...names } = toolNames;
    expect([...CHANGE_TOOL_NAMES].sort()).toEqual(Object.values(names).sort());
  });

  it('comes with no other module, so no schema loads with a name', () => {
    expect(source).not.toMatch(/^\s*import\b|\bfrom\s*['"]|\bimport\s*\(/m);
  });
});
