import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';
import { jpegFile, pngFile } from '../../../src/shared/photo/testing/photoFixtures.js';
import { APP_CLIENT_TOOLS, CLIENT_TOOLS, clientRun } from './clientTools.js';
import { pictureSchema, picturesById, picturesMatch, readPicture } from './picture.js';
import { messageTokens, overBodyCap } from './size.js';
import { toolResult } from './tools.js';

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const bytes = jpegFile(1024, 640);
const shown = {
  outcome: 'shown',
  design: 'Screw bin',
  sha256: hash(bytes),
  width: 1024,
  height: 640,
};
const result = { callId: 'toolu_p', status: 'shared' as const, data: shown };
const tool = APP_CLIENT_TOOLS.get('see_preview');
if (tool === undefined) throw new Error('no see_preview');

describe('a picture of the preview', () => {
  it('reads a JPEG to its hash and size, and refuses another file or a long edge past the cap', () => {
    expect(readPicture(base64(bytes))).toEqual({ sha256: hash(bytes), width: 1024, height: 640 });
    expect(readPicture(base64(pngFile(8, 8, () => [0, 0, 0])))).toBeNull();
    expect(readPicture(base64(jpegFile(1025, 100)))).toBeNull();
    const big = new Uint8Array(300_001);
    big.set(jpegFile(8, 8));
    expect(readPicture(base64(big))).toBeNull();
    expect(readPicture('')).toBeNull();
    expect(pictureSchema.safeParse({ callId: 'c', mediaType: 'image/png', data: '' }).success).toBe(
      false
    );
  });

  it('matches the bytes only to the hash and the size that the result signed', () => {
    expect(picturesMatch(base64(bytes), shown)).toBe(true);
    expect(picturesMatch(base64(jpegFile(1024, 641)), shown)).toBe(false);
    expect(picturesMatch(base64(bytes), { ...shown, width: 1000 })).toBe(false);
  });

  it('refuses two pictures for one call', () => {
    const picture = { callId: 'c', mediaType: 'image/jpeg' as const, data: base64(bytes) };
    expect(picturesById([picture])?.get('c')).toBe(base64(bytes));
    expect(picturesById([picture, picture])).toBeNull();
    expect(picturesById(undefined)?.size).toBe(0);
  });

  it('gives the model the picture beside its text, and a note in its place without it', () => {
    const run = clientRun(tool, {}, result, base64(bytes));
    expect(run?.image).toBe(base64(bytes));
    expect(run?.content).toContain('as the reader sees it now');
    const block = toolResult('toolu_p', run ?? { content: '', isError: true, label: '' });
    expect(block.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64(bytes) } },
      { type: 'text', text: run?.content },
    ]);
    const later = clientRun(tool, {}, result);
    expect(later?.image).toBeUndefined();
    expect(later?.content).toContain('The model saw it only while it answered the question');
  });

  it('names a named view in its text and in the note of a later turn, and the device that takes none', () => {
    const under = { ...result, data: { ...shown, view: 'underside' } };
    const run = clientRun(tool, { view: 'underside' }, under, base64(bytes));
    expect(run?.image).toBe(base64(bytes));
    expect(run?.content).toContain('from below, framed on the whole bin, 1024 × 640 px');
    expect(run?.content).toContain('The front of the bin is at the top of the picture');
    expect(run?.content).toContain("The reader's own view did not move");
    const top = clientRun(
      tool,
      { view: 'top' },
      { ...result, data: { ...shown, view: 'top' } },
      base64(bytes)
    );
    expect(top?.content).toContain('from the top, framed on the whole bin');
    expect(top?.content).not.toContain('front of the bin is at the top');
    expect(clientRun(tool, { view: 'underside' }, under)?.content).toContain(
      'the design "Screw bin" from below, 1024 × 640 px'
    );
    const building = { ...result, data: { ...shown, building: true } };
    expect(clientRun(tool, {}, building, base64(bytes))?.content).toContain(
      'A build of the design was still running, so the picture can show the bin before its last change'
    );
    expect(run?.content).not.toContain('still running');
    const none = { ...result, data: { outcome: 'noView' } };
    expect(clientRun(tool, { view: 'top' }, none)?.content).toContain(
      'Call see_preview without view'
    );
  });

  it('refuses bytes that the result does not name, and bytes beside another result', () => {
    expect(clientRun(tool, {}, result, base64(jpegFile(1024, 641)))).toBeNull();
    const none = { ...result, data: { outcome: 'notShown' } };
    expect(clientRun(tool, {}, none, base64(bytes))).toBeNull();
    expect(
      clientRun(tool, {}, { callId: 'toolu_p', status: 'declined' }, base64(bytes))
    ).toBeNull();
    const read = APP_CLIENT_TOOLS.get('find_build_cause');
    if (read === undefined) throw new Error('no find_build_cause');
    const builds = { callId: 'c', status: 'shared' as const, data: { outcome: 'noDesign' } };
    expect(clientRun(read, {}, builds, base64(bytes))).toBeNull();
  });

  it('is a read of the app door only', () => {
    expect(tool.kind).toBe('yours');
    expect(CLIENT_TOOLS.has('see_preview')).toBe(false);
  });

  it('counts a picture in a tool result by its pixels, not by its base64', () => {
    const padded = new Uint8Array(200_000);
    padded.set(bytes);
    const run = { isError: false, label: 'Looking', content: 'The picture shows it.' };
    const tokens = (image?: string) =>
      messageTokens([{ role: 'user', content: [toolResult('toolu_p', { ...run, image })] }]);
    const pixels = Math.ceil((1024 * 640) / 750);
    // Only the wrapper of the image and the text blocks adds to the pixels.
    expect(tokens(base64(padded)) - tokens()).toBeGreaterThanOrEqual(pixels);
    expect(tokens(base64(padded)) - tokens()).toBeLessThan(pixels + 40);
  });

  it('lets an app resume carry two pictures beside a photo, past the body cap of text', () => {
    const picture = { callId: 'c', mediaType: 'image/jpeg', data: 'A'.repeat(400_000) };
    const body = {
      door: 'app',
      photo: { data: 'A'.repeat(2_000_000) },
      pictures: [picture, picture],
    };
    expect(overBodyCap(2_800_000 + 400_000, body, 'resume')).toBe(false);
    expect(overBodyCap(2_800_000 + 600_000, body, 'resume')).toBe(true);
    expect(overBodyCap(900_000, { door: 'docs', pictures: [picture, picture] }, 'resume')).toBe(
      true
    );
  });
});

describe('a picture of the layout grid', () => {
  const grid = APP_CLIENT_TOOLS.get('see_layout');
  if (grid === undefined) throw new Error('no see_layout');
  const layout = {
    outcome: 'shown',
    layout: 'Kitchen drawer',
    layer: { name: 'Bottom', number: 1, count: 1 },
    lowerBins: false,
    proposed: false,
    sha256: hash(bytes),
    width: 1024,
    height: 640,
  };
  const seen = { callId: 'toolu_g', status: 'shared' as const, data: layout };

  it('gives the model the picture with the axes of the layout read, and a note on a later turn', () => {
    const run = clientRun(grid, {}, seen, base64(bytes));
    expect(run?.image).toBe(base64(bytes));
    expect(run?.content).toContain(
      'the whole layout grid of "Kitchen drawer" at the reader\'s zoom, 1024 × 640 px, also any part that the reader must scroll to see'
    );
    expect(run?.content).toContain('The front of the drawer is at the bottom, where y is 0');
    expect(run?.content).toContain('"+.5" marks a half cell at an edge');
    expect(run?.content).toContain('At a small zoom, the grid shows no axis numbers');
    expect(run?.content).not.toContain('Ghost bins');
    expect(run?.content).not.toContain('layer');
    expect(clientRun(grid, {}, seen)?.content).toContain('Call see_layout again');
  });

  it('names the layer that the grid shows, and the bins of the layers below it', () => {
    const upper = {
      ...seen,
      data: { ...layout, layer: { name: 'Top', number: 2, count: 3 }, lowerBins: true },
    };
    const content = clientRun(grid, {}, upper, base64(bytes))?.content;
    expect(content).toContain('It shows layer 2 of 3, "Top", counted from the bottom.');
    expect(content).toContain('The bins of the layers below it show too, without labels.');
  });

  it('names the ghost bins of a proposed change', () => {
    const ghosts = { ...seen, data: { ...layout, proposed: true } };
    expect(clientRun(grid, {}, ghosts, base64(bytes))?.content).toContain(
      'Ghost bins on it show a proposed change that the reader has not applied'
    );
  });

  it('refuses bytes that the result does not name, and sends the other outcomes as text', () => {
    expect(clientRun(grid, {}, seen, base64(jpegFile(1024, 641)))).toBeNull();
    for (const outcome of ['noLayout', 'notShown', 'tooLarge', 'limit']) {
      const none = { ...seen, data: { outcome } };
      expect(clientRun(grid, {}, none, base64(bytes))).toBeNull();
      expect(clientRun(grid, {}, none)?.content).toMatch(/took no picture/);
    }
  });

  it('is a read of the app door only', () => {
    expect(grid.kind).toBe('yours');
    expect(CLIENT_TOOLS.has('see_layout')).toBe(false);
  });
});

describe('the photo of the chat, seen again', () => {
  const look = APP_CLIENT_TOOLS.get('see_photo');
  if (look === undefined) throw new Error('no see_photo');
  const photo = { outcome: 'shown', sha256: hash(bytes), width: 1024, height: 640 };
  const seen = { callId: 'toolu_p', status: 'shared' as const, data: photo };

  it('gives the model the photo for this question, and a note on a later turn', () => {
    const run = clientRun(look, {}, seen, base64(bytes));
    expect(run?.image).toBe(base64(bytes));
    expect(run?.content).toContain('the newest photo that the reader sent in this chat');
    expect(run?.content).toContain('take sizes from read_photo_outlines');
    const later = clientRun(look, {}, seen);
    expect(later?.image).toBeUndefined();
    expect(later?.content).toContain('Call see_photo again');
  });

  it('refuses bytes that the result does not name, and sends the other outcomes as text', () => {
    expect(clientRun(look, {}, seen, base64(jpegFile(1024, 641)))).toBeNull();
    const none = { ...seen, data: { outcome: 'noPhoto' } };
    expect(clientRun(look, {}, none, base64(bytes))).toBeNull();
    expect(clientRun(look, {}, none)?.content).toContain('send the photo again');
    const limit = { ...seen, data: { outcome: 'limit' } };
    expect(clientRun(look, {}, limit)?.content).toMatch(/at most 2 pictures/);
    const failed = { ...seen, data: { outcome: 'failed' } };
    expect(clientRun(look, {}, failed)?.content).toContain('Do not guess what it shows');
  });
});
