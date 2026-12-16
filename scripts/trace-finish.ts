/**
 * The scan page's trace steps for the GPU trace service, in Node. One photo a run:
 *
 *   in   {"width", "height", "sent": {"width", "height"}, "settings": {"card"?, "keepHoles"?}}\n
 *        then width * height * 4 bytes of RGBA
 *   out  {"ask": {"region", "hints"} | null}\n
 *   in   {"reply": <the service's trace result> | null}\n
 *   out  {"finished": <FinishedPhoto, each tool with its trace number> | "none" | null}\n
 *
 * The GPU trace service (services/trace) drives it.
 * scripts/build-trace-finish.ts bundles it for the service's image.
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { photoTraceNumbers } from '@/agent/tools/photoScan';
import { finishPhoto, preparePhoto } from '@/shared/scanReview/photoFinish';
import type { FinishedPhoto, PhotoSettings } from '@/shared/scanReview/photoFinish';

/** The long edge of the copy that the scan page traces (`decodeImageToCanvas`). */
const MAX_TRACE_EDGE = 1280;
const MAX_SENT_EDGE = 4096;
const MAX_HEADER = 64 * 1024;
const MAX_REPLY = 16 * 1024 * 1024;

class Framed {
  private parts: Buffer[] = [];
  private size = 0;
  private readonly source: AsyncIterator<Uint8Array>;

  constructor(source: AsyncIterator<Uint8Array>) {
    this.source = source;
  }

  private async more(): Promise<boolean> {
    const next = await this.source.next();
    if (next.done === true) return false;
    const chunk = Buffer.from(next.value);
    this.parts.push(chunk);
    this.size += chunk.length;
    return true;
  }

  private flat(): Buffer {
    const all = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts, this.size);
    this.parts = [all];
    return all;
  }

  private rest(all: Buffer, from: number): void {
    this.parts = [all.subarray(from)];
    this.size = all.length - from;
  }

  async line(limit: number): Promise<string> {
    for (;;) {
      const all = this.flat();
      const at = all.indexOf(0x0a);
      if (at > limit) throw new Error('A line is too long.');
      if (at >= 0) {
        this.rest(all, at + 1);
        return all.subarray(0, at).toString('utf8');
      }
      if (all.length > limit) throw new Error('A line is too long.');
      if (!(await this.more())) throw new Error('The input ended before a line did.');
    }
  }

  async bytes(count: number): Promise<Buffer> {
    while (this.size < count) {
      if (!(await this.more())) throw new Error('The input ended before the photo did.');
    }
    const all = this.flat();
    this.rest(all, count);
    return all.subarray(0, count);
  }
}

const edge = (value: unknown, most: number): number => {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > most) {
    throw new Error(`A size must be a whole number from 1 to ${most}.`);
  }
  return value as number;
};

function settingsOf(value: unknown): PhotoSettings {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null) throw new Error('settings must be an object.');
  const { card, keepHoles } = value as { card?: unknown; keepHoles?: unknown };
  const settings: { card?: PhotoSettings['card']; keepHoles?: boolean } = {};
  if (card !== undefined) {
    const { longMm, shortMm } = (card ?? {}) as { longMm?: unknown; shortMm?: unknown };
    const ok = (mm: unknown): mm is number => typeof mm === 'number' && mm >= 10 && mm <= 300;
    if (!ok(longMm) || !ok(shortMm) || shortMm > longMm) throw new Error('card is not a size.');
    settings.card = { longMm, shortMm };
  }
  if (keepHoles !== undefined) {
    if (typeof keepHoles !== 'boolean') throw new Error('keepHoles must be true or false.');
    settings.keepHoles = keepHoles;
  }
  return settings;
}

type NumberedPhoto = Omit<FinishedPhoto, 'tools'> & {
  readonly tools: readonly (FinishedPhoto['tools'][number] & { readonly trace: number | null })[];
};

/**
 * The photo with the number that read_photo_scan will give each tool's trace,
 * so a picture of the photo can name the traces as the assistant reads them.
 */
export function withTraceNumbers<T extends FinishedPhoto | 'none' | null>(
  finished: T
): T extends FinishedPhoto ? NumberedPhoto : T;
export function withTraceNumbers(
  finished: FinishedPhoto | 'none' | null
): NumberedPhoto | 'none' | null {
  if (finished === null || finished === 'none') return finished;
  const numbers = photoTraceNumbers(finished.svg);
  return {
    ...finished,
    tools: finished.tools.map((tool, at) => ({ ...tool, trace: numbers.at(at) ?? null })),
  };
}

export async function runTraceFinish(
  input: AsyncIterable<Uint8Array>,
  write: (line: string) => void
): Promise<void> {
  const framed = new Framed(input[Symbol.asyncIterator]());
  const header = JSON.parse(await framed.line(MAX_HEADER)) as Record<string, unknown>;
  const width = edge(header.width, MAX_TRACE_EDGE);
  const height = edge(header.height, MAX_TRACE_EDGE);
  const sentSize = (header.sent ?? {}) as { width?: unknown; height?: unknown };
  const sent = {
    width: edge(sentSize.width, MAX_SENT_EDGE),
    height: edge(sentSize.height, MAX_SENT_EDGE),
  };
  const settings = settingsOf(header.settings);
  const pixels = await framed.bytes(width * height * 4);
  const image = {
    width,
    height,
    data: new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length),
  };
  const prepared = preparePhoto(image, sent, settings);
  write(`${JSON.stringify({ ask: prepared.ask })}\n`);
  const { reply } = JSON.parse(await framed.line(MAX_REPLY)) as { reply?: unknown };
  const finished = withTraceNumbers(finishPhoto(image, prepared, reply ?? null));
  write(`${JSON.stringify({ finished })}\n`);
}

async function main(): Promise<void> {
  try {
    await runTraceFinish(process.stdin, (line) => process.stdout.write(line));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

const entry = process.argv.at(1);
// Node resolves symlinks for `import.meta.url` but not for `argv`.
if (entry !== undefined && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  await main();
}
