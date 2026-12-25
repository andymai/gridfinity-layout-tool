// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { designId } from '@/core/types';
import type { OverhangConfig } from '@/core/types';
import {
  forgetGoneDesigns,
  forgetMargin,
  lentMargin,
  marginCopies,
  noteLentMargin,
  noteMarginCopy,
} from './marginLedger';

const side = (left: number): OverhangConfig => ({ left, right: 0, front: 0, back: 0 });
const lent = { written: side(8), previous: side(2) };
const tray = designId('tray');

beforeEach(() => localStorage.clear());

describe('marginLedger', () => {
  it('keeps what the margin replaced until the design gets it back', () => {
    expect(lentMargin(tray)).toBeNull();
    noteLentMargin(tray, lent);
    expect(lentMargin(tray)).toEqual(lent);
    noteLentMargin(tray, null);
    expect(lentMargin(tray)).toBeNull();
  });

  it('takes no new note at the limit, and gives up none that a design needs', () => {
    noteLentMargin(tray, lent);
    for (let n = 0; n < 499; n += 1) noteLentMargin(designId(`d${n}`), lent);
    expect(noteLentMargin(designId('late'), lent)).toBe(false);
    expect(noteLentMargin(designId('late'), null)).toBe(true);
    expect(noteLentMargin(designId('d0'), { ...lent, written: side(9) })).toBe(true);
    expect(lentMargin(tray)).toEqual(lent);
  });

  it('makes room at the limit from designs that are gone, and only then', () => {
    noteLentMargin(tray, lent);
    noteLentMargin(designId('gone'), lent);
    forgetGoneDesigns(new Set([tray]));
    // Undo can still bring it back.
    expect(lentMargin(designId('gone'))).toEqual(lent);
    for (let n = 0; n < 498; n += 1) noteLentMargin(designId(`d${n}`), lent);
    forgetGoneDesigns(new Set([tray]));
    expect(noteLentMargin(designId('late'), lent)).toBe(true);
    expect(lentMargin(tray)).toEqual(lent);
    expect(lentMargin(designId('gone'))).toBeNull();
  });

  it('reads damaged storage as no notes', () => {
    localStorage.setItem('gridfinity-design-margins-v1', '{');
    expect(lentMargin(tray)).toBeNull();
    noteLentMargin(tray, lent);
    expect(lentMargin(tray)).toEqual(lent);
  });

  it('knows the design that a copy came from, also after the copy gave its margin back', () => {
    const copy = designId('copy');
    noteMarginCopy(copy, { of: tray, plain: false }, lent);
    expect(lentMargin(copy)).toEqual(lent);
    noteLentMargin(copy, null);
    expect(lentMargin(copy)).toBeNull();
    expect(marginCopies().get(copy)).toEqual({ of: tray, plain: false });
    expect(marginCopies().has(tray)).toBe(false);
    forgetMargin(copy);
    expect(marginCopies().size).toBe(0);
  });

  it('has no note for a name that every object has', () => {
    expect(lentMargin(designId('constructor'))).toBeNull();
  });
});
