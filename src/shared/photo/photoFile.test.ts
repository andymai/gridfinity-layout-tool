import { describe, it, expect } from 'vitest';
import { dragHasPhoto, firstPhoto } from './photoFile';

const file = (name: string, type: string): File => new File(['x'], name, { type });

describe('firstPhoto', () => {
  it('picks the first photo and passes over an SVG outline', () => {
    const svg = file('outline.svg', 'image/svg+xml');
    const jpg = file('tools.jpg', 'image/jpeg');
    const png = file('more.png', 'image/png');
    expect(firstPhoto([svg, jpg, png])).toBe(jpg);
  });

  it('takes an iPhone photo that the system gave no type', () => {
    const heic = file('IMG_4890.HEIC', '');
    expect(firstPhoto([file('notes.txt', 'text/plain'), heic])).toBe(heic);
  });

  it('finds nothing in text or an empty list', () => {
    expect(firstPhoto([file('notes.txt', 'text/plain')])).toBeNull();
    expect(firstPhoto(undefined)).toBeNull();
  });
});

describe('dragHasPhoto', () => {
  const items = (...types: string[]) =>
    types.map((type) => ({ kind: 'file', type })) as unknown as DataTransferItemList;

  it('sees a photo in a drag before the drop', () => {
    expect(dragHasPhoto(items('image/png'))).toBe(true);
    expect(dragHasPhoto(items('image/svg+xml', 'text/plain'))).toBe(false);
    expect(dragHasPhoto(null)).toBe(false);
  });

  it('lets a file with no type through, as a HEIC photo can come', () => {
    expect(dragHasPhoto(items(''))).toBe(true);
    expect(dragHasPhoto([{ kind: 'string', type: '' }] as unknown as DataTransferItemList)).toBe(
      false
    );
  });
});
