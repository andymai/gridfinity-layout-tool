// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { changeLinkFromURL, clearChangeLinkFromURL } from './changeLinkFragment';

describe('the #changes= fragment', () => {
  it('reads the fragment once, and clears it so a reload does not offer it again', () => {
    window.history.replaceState(null, '', '/?x=1#changes=v1.abc');
    expect(changeLinkFromURL()).toBe('v1.abc');
    clearChangeLinkFromURL();
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?x=1');
    expect(changeLinkFromURL()).toBeNull();
  });
});
