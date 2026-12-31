import { randomUUID } from 'crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  ADD_PHOTO_OUTLINES_DESCRIPTION,
  PHOTO_SCAN_LIMITS,
  READ_PHOTO_SCAN_DESCRIPTION,
  START_PHOTO_SCAN_DESCRIPTION,
  addPhotoOutlinesInput,
  readPhotoScanData,
  readPhotoScanInput,
  runReadPhotoScan,
  sketchSvg,
  startPhotoScanData,
  startPhotoScanInput,
} from '../agent/index.js';
import type { PageStep, StoredPhotoScan } from '../agent/index.js';
import { appendAssistantScanPhoto } from '../assistantScan.js';
import { checkRateLimit, getClientIP, getRedis } from '../rateLimit.js';
import { scanSessionKey, scanSessionPhotosKey, scanSessionStepKey } from '../redisKeys.js';
import {
  ASSISTANT_SCAN_PHOTOS,
  ASSISTANT_SCAN_TTL_SECONDS,
  isAssistantScan,
  shownScanStep,
  validateScanSvg,
} from '../scanSession.js';
import type { AssistantScanPhoto, ScanSessionRecord } from '../scanSession.js';
import { svgPng } from './planImage.js';
import { toolFailure } from './toolFailure.js';

export const PHOTO_SCAN_TOOL_NAMES = [
  'start_photo_scan',
  'read_photo_scan',
  'add_photo_outlines',
] as const;

/** The kill switch of photo scans: anything but `true` keeps their tools off the server. */
export const photoScansOn = (): boolean => process.env.MCP_PHOTO_TRACE_ENABLED === 'true';

// A call of design_bin reads at most this many scans; a trace of another scan finds no outline.
const SCANS_PER_CALL = 8;

const UNAVAILABLE = 'Photo scans are not available now. Try again later.';

function photoOf(stored: string): AssistantScanPhoto | null {
  try {
    const photo = JSON.parse(stored) as Partial<AssistantScanPhoto> | null;
    return typeof photo?.svg === 'string'
      ? { svg: photo.svg, ...(typeof photo.seq === 'number' ? { seq: photo.seq } : {}) }
      : null;
  } catch {
    return null;
  }
}

/** A scan that an assistant opened and that is still open, or null. Throws when Redis does. */
export async function readPhotoScan(scan: string): Promise<StoredPhotoScan | null> {
  const redis = getRedis();
  if (!redis) return null;
  const key = scanSessionKey(scan);
  // One read for each key: a sharded Redis refuses a command over keys in two slots.
  const [record, ttl, listed, [newestReport]] = await Promise.all([
    redis.get(key),
    redis.ttl(key),
    redis.lrange(scanSessionPhotosKey(scan), 0, ASSISTANT_SCAN_PHOTOS - 1),
    redis.zrevrange(scanSessionStepKey(scan), 0, 0),
  ]);
  if (record === null || !isAssistantScan(record)) return null;
  const photos = listed.flatMap((stored) => photoOf(stored) ?? []);
  const last = photos.at(-1);
  const shown = shownScanStep(
    {
      status: last === undefined ? 'pending' : 'ready',
      createdAt: '',
      ...(last?.seq === undefined ? {} : { seq: last.seq }),
    },
    newestReport
  );
  const page: PageStep | null = shown === 'sent' ? null : shown;
  return {
    scan,
    photos: photos.map((photo) => photo.svg),
    page,
    expiresInSeconds: Math.max(0, ttl),
  };
}

/** The photos of each open scan among `scans`, for the traces of design_bin. */
export async function scanPhotos(
  scans: readonly string[]
): Promise<ReadonlyMap<string, readonly string[]>> {
  const read = await Promise.all(scans.slice(0, SCANS_PER_CALL).map(readPhotoScan));
  return new Map(read.flatMap((scan) => (scan === null ? [] : [[scan.scan, scan.photos]])));
}

async function openPhotoScan(origin: string): Promise<{ scan: string; link: string } | null> {
  const redis = getRedis();
  if (!redis) return null;
  const scan = randomUUID();
  const record: ScanSessionRecord = {
    status: 'pending',
    createdAt: new Date().toISOString(),
    assistant: true,
  };
  await redis.set(scanSessionKey(scan), JSON.stringify(record), 'EX', ASSISTANT_SCAN_TTL_SECONDS);
  return { scan, link: `${origin}/scan/${scan}?for=assistant` };
}

async function qrPng(link: string): Promise<string | null> {
  const { toString } = await import('qrcode');
  return svgPng(await toString(link, { type: 'svg', margin: 2 }), 100);
}

const NO_SCAN = `No open photo scan has that id. A scan lasts ${PHOTO_SCAN_LIMITS.MINUTES} minutes: call start_photo_scan for a new one.`;

const FULL = `This scan holds ${ASSISTANT_SCAN_PHOTOS} photos, the most that it takes. Call start_photo_scan for a new one.`;

const text = (value: string) => ({ type: 'text' as const, text: value });
const png = (data: string) => ({ type: 'image' as const, data, mimeType: 'image/png' });

export function registerPhotoScanTools(server: McpServer, origin: string): void {
  server.registerTool(
    'start_photo_scan',
    {
      title: 'Start a photo scan',
      description: START_PHOTO_SCAN_DESCRIPTION,
      inputSchema: startPhotoScanInput,
      outputSchema: startPhotoScanData,
      annotations: {
        title: 'Start a photo scan',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const opened = await openPhotoScan(origin);
      if (opened === null) return toolFailure('unavailable', UNAVAILABLE);
      const qr = await qrPng(opened.link);
      const data = { ...opened, expiresInMinutes: PHOTO_SCAN_LIMITS.MINUTES };
      return {
        content: [
          text(
            `Photo scan ${opened.scan} is open for ${PHOTO_SCAN_LIMITS.MINUTES} minutes. Give the person this link, which opens the scan page of the app: ${opened.link}\nOn a computer, the QR code opens it on a phone. On the page, the person lays the tools apart on a sheet of paper, the printed calibration sheet or a baseplate, or puts a bank card beside them, and takes a photo from straight above. The page traces the tools, the person removes a wrong outline, and the page sends the outlines. The person can send up to ${PHOTO_SCAN_LIMITS.PHOTOS} photos. Ask them to tell you when the page has sent them, then call read_photo_scan with this scan id.`
          ),
          ...(qr === null ? [] : [png(qr)]),
          {
            type: 'resource_link' as const,
            uri: opened.link,
            name: 'Photo scan',
            title: 'Open the photo scan page of the Gridfinity Layout Tool',
            mimeType: 'text/html',
          },
        ],
        structuredContent: data,
      };
    }
  );

  server.registerTool(
    'read_photo_scan',
    {
      title: 'Read a photo scan',
      description: READ_PHOTO_SCAN_DESCRIPTION,
      inputSchema: readPhotoScanInput,
      outputSchema: readPhotoScanData,
      annotations: {
        title: 'Read a photo scan',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ scan }) => {
      if (!getRedis()) return toolFailure('unavailable', UNAVAILABLE);
      return readScan(scan);
    }
  );

  const readScan = async (scan: string) => {
    const stored = await readPhotoScan(scan);
    if (stored === null) return toolFailure('gone', NO_SCAN);
    const run = runReadPhotoScan(stored);
    if (run.isError || run.data === undefined) return toolFailure('input', run.content);
    const pictures: string[] = [];
    for (const picture of run.pictures) {
      const drawn = await svgPng(picture.svg, picture.width);
      if (drawn !== null) pictures.push(drawn);
    }
    return {
      content: [text(run.content), ...pictures.map(png)],
      structuredContent: run.data,
    };
  };

  server.registerTool(
    'add_photo_outlines',
    {
      title: 'Add outlines that you drew to a photo scan',
      description: ADD_PHOTO_OUTLINES_DESCRIPTION,
      inputSchema: addPhotoOutlinesInput,
      outputSchema: readPhotoScanData,
      annotations: {
        title: 'Add outlines that you drew to a photo scan',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input, ctx) => {
      const redis = getRedis();
      if (!redis) return toolFailure('unavailable', UNAVAILABLE);
      // The door passes the request on, with its forwarded address.
      const address = ctx.http?.req ? getClientIP(ctx.http.req) : 'unknown';
      const limit = await checkRateLimit(address, 'mcp.photoOutlines');
      if (!limit.allowed) {
        return toolFailure('rate', 'Too many outlines from this address. Try again in an hour.');
      }
      if ((await readPhotoScan(input.scan)) === null) return toolFailure('gone', NO_SCAN);
      const sketched = sketchSvg(input);
      if (!sketched.ok) return toolFailure('input', sketched.error);
      const checked = validateScanSvg(sketched.value);
      if (!checked.valid) return toolFailure('input', checked.error);
      const appended = await appendAssistantScanPhoto(redis, input.scan, { svg: checked.svg });
      if (appended === 'expired') return toolFailure('gone', NO_SCAN);
      if (appended === 'full') return toolFailure('quota', FULL);
      return readScan(input.scan);
    }
  );
}
