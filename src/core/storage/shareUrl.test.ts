// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getSharedLayoutFromURL,
  isShareURL,
} from './shareUrl';

describe('getPlanLinkFromURL', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('reads the encoded plan and leaves a #share= link alone', () => {
    window.location.hash = '#plan=v1.abc';
    expect(getPlanLinkFromURL()).toBe('v1.abc');
    expect(getSharedLayoutFromURL()).toBeNull();
    window.location.hash = '#share=abc';
    expect(getPlanLinkFromURL()).toBeNull();
  });
});

describe('getLayoutLinkFromURL', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('reads the encoded layout file, and leaves a plan link and a share link alone', () => {
    window.location.hash = '#layout=v1.abc';
    expect(getLayoutLinkFromURL()).toBe('v1.abc');
    expect(getPlanLinkFromURL()).toBeNull();
    expect(getSharedLayoutFromURL()).toBeNull();
    expect(isShareURL()).toBe(true);
    window.location.hash = '#plan=v1.abc';
    expect(getLayoutLinkFromURL()).toBeNull();
    window.location.hash = '#layers';
    expect(getLayoutLinkFromURL()).toBeNull();
  });
});
