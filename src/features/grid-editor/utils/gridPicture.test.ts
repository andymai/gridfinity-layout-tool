import { afterEach, describe, expect, it } from 'vitest';
import { gridPictureElement, gridPictureRef } from './gridPicture';

const element = (): HTMLElement => ({}) as HTMLElement;

let cleanups: Array<() => void> = [];

function register(element: HTMLElement): () => void {
  const cleanup = gridPictureRef(element);
  if (cleanup === undefined) throw new Error('no cleanup');
  cleanups.push(cleanup);
  return cleanup;
}

afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

describe('gridPictureRef', () => {
  it('holds the grid until its cleanup runs', () => {
    const grid = element();
    const cleanup = register(grid);
    expect(gridPictureElement()).toBe(grid);
    cleanup();
    expect(gridPictureElement()).toBeNull();
  });

  it('keeps a newer grid when an older one cleans up after it', () => {
    const older = register(element());
    const newer = element();
    register(newer);
    older();
    expect(gridPictureElement()).toBe(newer);
  });

  it('ignores null', () => {
    expect(gridPictureRef(null)).toBeUndefined();
    expect(gridPictureElement()).toBeNull();
  });
});
