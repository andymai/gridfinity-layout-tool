import { describe, expect, it } from 'vitest';
import { accountInstructions } from './accountInstructions.js';
import { ACCOUNT_READ_TOOL_NAMES } from './accountTools.js';
import { ACCOUNT_WRITE_TOOL_NAMES } from './accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES } from './editTools.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES } from './proposalTools.js';

const SCOPES = ['library:read', 'library:write', 'library:edit'] as const;
const TOOLS = {
  'library:read': ACCOUNT_READ_TOOL_NAMES,
  'library:write': [...ACCOUNT_WRITE_TOOL_NAMES, ...ACCOUNT_PROPOSAL_TOOL_NAMES],
  'library:edit': ACCOUNT_EDIT_TOOL_NAMES,
} as const;
const GRANTS = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) =>
  SCOPES.filter((_scope, index) => (bits >> index) % 2 === 1)
);
const sentences = (text: string): string[] => text.split(/(?<=[.:]) (?=[A-Z])/);

describe('accountInstructions', () => {
  it.each(GRANTS.map((grant) => [grant]))(
    'names each account tool for the grant %j, with its access',
    (grant) => {
      const parts = sentences(accountInstructions(grant));
      for (const scope of SCOPES) {
        const has = (grant as readonly string[]).includes(scope);
        for (const name of TOOLS[scope]) {
          const naming = parts.filter((part) => part.includes(name));
          expect(naming.length, name).toBeGreaterThan(0);
          for (const part of naming) {
            expect(part.includes('does not have access'), `${name}: ${part}`).toBe(!has);
          }
        }
      }
    }
  );

  it('tells a grant with a missing scope what a call of such a tool does', () => {
    const rule = 'Its call asks for the access, and only the maker can give it';
    for (const grant of GRANTS) {
      expect(accountInstructions(grant).includes(rule)).toBe(grant.length < SCOPES.length);
    }
  });

  it('sends a grant that can propose to the proposal, not to the direct change', () => {
    const propose = 'Propose the change, unless the maker asks for a direct change.';
    expect(accountInstructions(['library:read', 'library:write'])).toContain(propose);
    expect(accountInstructions(['library:read'])).not.toContain(propose);
    expect(accountInstructions(SCOPES)).not.toContain(propose);
  });

  it('tells each grant that the settings of the app stay on the device', () => {
    for (const grant of GRANTS) {
      expect(accountInstructions(grant)).toContain(
        "They stay on the maker's device, so no tool reads or changes them."
      );
    }
  });

  it('has no empty part', () => {
    for (const grant of GRANTS) expect(accountInstructions(grant)).not.toMatch(/ {2}|^ | $/);
  });
});
