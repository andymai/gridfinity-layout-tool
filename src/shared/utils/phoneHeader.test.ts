import { describe, expect, it } from 'vitest';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from './phoneHeader';

describe('phone header classes', () => {
  it('ties Redo to the row by the name of the group', () => {
    const group = PHONE_ACTIONS.replace('group/', '');
    expect(REDO_GIVES_WAY).toContain(`/${group}:hidden`);
  });
});
