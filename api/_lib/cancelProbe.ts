import { waitUntil } from '@vercel/functions';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const records = new Map<string, string[]>();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Streams for 6 s with no model call, and records which signals arrive after the client leaves. */
export async function cancelProbe(req: VercelRequest, res: VercelResponse): Promise<unknown> {
  const id = String(req.query.id);
  if (req.method === 'GET') return res.status(200).json({ log: records.get(id) ?? null });
  const log: string[] = [];
  records.set(id, log);
  const started = Date.now();
  const note = (message: string): void => {
    log.push(`${Date.now() - started}ms ${message}`);
    process.stdout.write(`cancel-probe ${id} ${log.at(-1) ?? ''}\n`);
  };
  note(`body ${JSON.stringify(req.body)}`);
  let left = false;
  req.on('error', (error) => note(`req error ${error.message}`));
  req.on('aborted', () => note('req aborted'));
  req.on('close', () => note('req close'));
  res.on('close', () => {
    note(`res close, writableEnded ${String(res.writableEnded)}`);
    left = true;
  });
  const run = async (): Promise<void> => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    for (let i = 0; i < 12 && !left; i++) {
      res.write(`data: ${i}\n\n`);
      await sleep(500);
    }
    note(`loop end, left ${String(left)}`);
    for (let i = 1; i <= 4; i++) {
      await sleep(1000);
      note(`work ${i}s after`);
    }
    res.end();
    waitUntil(sleep(2000).then(() => note('late waitUntil done')));
    note('work done');
  };
  const work = run();
  if (req.query.keep === '1') waitUntil(work);
  return work;
}
