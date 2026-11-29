// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  changeLinkFromURL,
  changeLinkInAddressBar,
  clearChangeLinkFromURL,
  settleChangeLink,
} from './changeLinkFragment';

describe('the #changes= fragment', () => {
  it('drops the fragment so a reload does not offer it again, and keeps the set until it settles', () => {
    window.history.replaceState(null, '', '/?x=1#changes=v1.abc');
    expect(changeLinkInAddressBar()).toBe(true);
    expect(changeLinkFromURL()).toBe('v1.abc');
    clearChangeLinkFromURL();
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?x=1');
    expect(changeLinkInAddressBar()).toBe(false);
    expect(changeLinkFromURL()).toBe('v1.abc');
    settleChangeLink();
    expect(changeLinkFromURL()).toBeNull();
  });
});
