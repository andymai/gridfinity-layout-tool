// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearSharedLayoutFromURL,
  generateShareableURL,
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getSharedLayoutFromURL,
  getShareLinkFromURL,
  isShareURL,
} from './shareUrl';
import { createTestLayout } from '@/test/testUtils';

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

describe('a #share= link', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('leaves out the layout that the sender has open, which no other browser has', () => {
    window.history.replaceState(null, '', '/l/abc123xyz789/workbench');
    const url = new URL(generateShareableURL(createTestLayout()));
    expect(url.pathname).toBe('/');
    expect(url.hash).toMatch(/^#share=./);
  });

  it('takes the layout of the sender out of the address once it is open', () => {
    window.history.replaceState(null, '', '/l/abc123xyz789/workbench#share=abc');
    expect(getShareLinkFromURL()).toBe('abc');
    clearSharedLayoutFromURL();
    expect(window.location.pathname + window.location.hash).toBe('/');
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
