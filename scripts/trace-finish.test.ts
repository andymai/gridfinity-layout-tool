import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finishPhoto, preparePhoto } from '@/shared/scanReview/photoFinish';
import type { FinishedPhoto } from '@/shared/scanReview/photoFinish';
import { svgFromShapes } from '@/shared/scanReview/scanShapes';
import type { Point } from '@/shared/scanTrace';
import { cardScene, toolEdge } from '@/shared/scanTrace/testing/cardScene';
import { buildTraceFinish } from './build-trace-finish';
import { runTraceFinish, withTraceNumbers } from './trace-finish';

const image = cardScene(true);
const SENT = { width: 720, height: 520 };
const header = { width: image.width, height: image.height, sent: SENT };
const reply = {
  width: SENT.width,
  height: SENT.height,
  tools: [{ outline: toolEdge().map((p) => [p.x * 2, p.y * 2]), holes: [] }],
};

function input(head: object = header, pixels: Uint8ClampedArray = image.data): Buffer {
  return Buffer.concat([
    Buffer.from(`${JSON.stringify(head)}\n`),
    Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    Buffer.from(`${JSON.stringify({ reply })}\n`),
  ]);
}

async function* inChunks(bytes: Buffer, size = 7_000): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

async function run(bytes: Buffer, chunk?: number): Promise<string[]> {
  const lines: string[] = [];
  await runTraceFinish(inChunks(bytes, chunk), (line) => lines.push(line));
  return lines;
}

const expected = (): string[] => {
  const prepared = preparePhoto(image, SENT);
  return [
    `${JSON.stringify({ ask: prepared.ask })}\n`,
    `${JSON.stringify({ finished: withTraceNumbers(finishPhoto(image, prepared, reply)) })}\n`,
  ];
};

describe('runTraceFinish', () => {
  it('answers each step as the scan page traces the photo, from input in any chunks', async () => {
    const lines = await run(input());
    expect(lines).toEqual(expected());
    const finished = (
      JSON.parse(lines[1]) as { finished: { scale: string; tools: { trace: number | null }[] } }
    ).finished;
    expect(finished.scale).toBe('card');
    expect(finished.tools.map((tool) => tool.trace)).toEqual([1]);
  });

  it('refuses a photo larger than the scan page traces, and input that ends early', async () => {
    await expect(run(input({ ...header, width: 4000 }))).rejects.toThrow('1 to 1280');
    await expect(run(input().subarray(0, 5_000))).rejects.toThrow('before the photo did');
    await expect(
      run(input({ ...header, settings: { card: { longMm: 5, shortMm: 4 } } }))
    ).rejects.toThrow('card is not a size');
  });

  it('refuses a line past its limit, however the input is cut', async () => {
    const long = input({ ...header, note: 'x'.repeat(70_000) });
    await expect(run(long, long.length)).rejects.toThrow('A line is too long.');
    await expect(run(long)).rejects.toThrow('A line is too long.');
  });
});

describe('withTraceNumbers', () => {
  const square = (x: number, side: number): Point[] => [
    { x, y: 0 },
    { x: x + side, y: 0 },
    { x: x + side, y: side },
    { x, y: side },
  ];

  it('numbers each tool as read_photo_scan numbers its trace', () => {
    const rings = [square(0, 40), square(60, 0), square(80, 30)];
    const photo: FinishedPhoto = {
      svg: svgFromShapes(
        rings.map((points) => ({ imagePoints: points, outputPoints: points })),
        'mm'
      ),
      units: 'mm',
      scale: null,
      tools: rings.map((points) => ({
        points: points.map((p) => [p.x, p.y] as const),
        long: 0,
        short: 0,
      })),
    };
    expect(withTraceNumbers(photo)?.tools.map((tool) => tool.trace)).toEqual([1, null, 2]);
  });

  it('passes a photo with no tool and a reply it cannot read as they are', () => {
    expect(withTraceNumbers('none')).toBe('none');
    expect(withTraceNumbers(null)).toBeNull();
  });
});

describe('the bundle', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-finish-'));
  });
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('gives the same answers in plain Node, from a folder with no node_modules', async () => {
    const file = path.join(dir, 'finish.mjs');
    await buildTraceFinish(file);
    const child = spawn(process.execPath, [file], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stdin.end(input());
    const code = await new Promise<number | null>((done) => child.on('close', done));
    expect(code).toBe(0);
    expect(Buffer.concat(out).toString('utf8')).toBe(expected().join(''));
  }, 60_000);
});
