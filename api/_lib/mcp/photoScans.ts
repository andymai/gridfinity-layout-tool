import { randomUUID } from 'crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  PHOTO_SCAN_LIMITS,
  READ_PHOTO_SCAN_DESCRIPTION,
  START_PHOTO_SCAN_DESCRIPTION,
  START_PHOTO_UPLOAD_DESCRIPTION,
  err,
  ok,
  readPhotoScanData,
  readPhotoScanInput,
  runReadPhotoScan,
  startPhotoScanData,
  startPhotoScanInput,
  startPhotoUploadData,
  startPhotoUploadInput,
} from '../agent/index.js';
import type { PageStep, Result, StoredPhotoScan } from '../agent/index.js';
import { checkRateLimit, getClientIP, getRedis } from '../rateLimit.js';
import {
  scanSessionKey,
  scanSessionPhotosKey,
  scanSessionStepKey,
  scanSessionUploadsKey,
} from '../redisKeys.js';
import {
  ASSISTANT_SCAN_PHOTOS,
  ASSISTANT_SCAN_TTL_SECONDS,
  isAssistantScan,
  shownScanStep,
} from '../scanSession.js';
import type { AssistantScanPhoto, ScanSessionRecord } from '../scanSession.js';
import { assistantTraceTokenAllowed, traceRest, traceServer } from '../traceServer.js';
import type { TraceServer } from '../traceServer.js';
import { TRACE_TOKEN_TTL_SECONDS, mintTraceToken } from '../traceToken.js';
import { svgPng } from './planImage.js';
import { toolFailure } from './toolFailure.js';
import type { McpFailure } from './toolFailure.js';

export const PHOTO_SCAN_TOOL_NAMES = [
  'start_photo_scan',
  'read_photo_scan',
  'start_photo_upload',
] as const;

/** The kill switch of photo scans: anything but `true` keeps their tools off the server. */
export const photoScansOn = (): boolean => process.env.MCP_PHOTO_TRACE_ENABLED === 'true';

// A call of design_bin reads at most this many scans; a trace of another scan finds no outline.
const SCANS_PER_CALL = 8;

const UNAVAILABLE = 'Photo scans are not available now. Try again later.';

// Each photo of a scan may need a second try, for a cold start or a blurred photo.
const UPLOADS_PER_SCAN = ASSISTANT_SCAN_PHOTOS * 2;
// Long enough for a warm service to answer, short enough not to hold the call.
const WARM_MS = 1_500;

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

interface Upload {
  readonly token: string;
  readonly server: TraceServer;
}

interface UploadRefusal {
  readonly reason: McpFailure;
  readonly text: string;
}

const refused = (reason: McpFailure, text: string) => err<UploadRefusal>({ reason, text });

/**
 * A token for one photo of an open scan, counted against the caller's address,
 * the scan and the day. Throws when Redis does.
 */
async function uploadToken(scan: string, address: string): Promise<Result<Upload, UploadRefusal>> {
  const server = traceServer();
  const redis = getRedis();
  if (server === null || redis === null) return refused('unavailable', UNAVAILABLE);
  const stored = await readPhotoScan(scan);
  if (stored === null) return refused('gone', NO_SCAN);
  // The day's cap for assistants is their own share, which the count below checks.
  const rest = await traceRest();
  if (rest?.reason === 'paused') {
    return refused(
      'unavailable',
      `GPU tracing is paused until ${rest.until.slice(0, 10)}. Use the link of start_photo_scan instead.`
    );
  }
  if (rest?.reason === 'unavailable') {
    return refused(
      'unavailable',
      'The GPU trace service does not answer now. Try again in a few minutes, or use the link of start_photo_scan.'
    );
  }
  if (stored.photos.length >= ASSISTANT_SCAN_PHOTOS) {
    return refused(
      'quota',
      `This scan holds ${ASSISTANT_SCAN_PHOTOS} photos, the most that it takes. Call start_photo_scan for a new one.`
    );
  }
  const limit = await checkRateLimit(address, 'trace.token');
  if (!limit.allowed) {
    return refused('rate', 'Too many photo uploads from this address. Try again in an hour.');
  }
  const key = scanSessionUploadsKey(scan);
  // Made with the scan's time left first, so that the count ends with the scan.
  await redis.set(key, '0', 'EX', Math.max(1, stored.expiresInSeconds), 'NX');
  if ((await redis.incr(key)) > UPLOADS_PER_SCAN) {
    return refused(
      'quota',
      `This scan gave ${UPLOADS_PER_SCAN} upload commands, the most that it gives. Call start_photo_scan for a new one.`
    );
  }
  if (!(await assistantTraceTokenAllowed())) {
    return refused(
      'quota',
      'The trace service reached its photos for today. Try again tomorrow, or use the link of start_photo_scan.'
    );
  }
  const token = mintTraceToken(server.secret, Math.floor(Date.now() / 1000), randomUUID(), scan);
  return ok({ token, server });
}

/** Starts a container while the agent runs the command. The token stays good for the photo. */
async function warm(server: TraceServer, token: string): Promise<void> {
  await fetch(`${server.url}/warm`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(WARM_MS),
  }).catch(() => undefined);
}

const uploadCommand = (url: string, token: string): string =>
  `curl -sS -o scan-photo.jpg -w '%{http_code}\\n' -H 'Authorization: Bearer ${token}' -F 'photo=@PHOTO' ${url}`;

const uploadText = (scan: string, command: string): string =>
  `Send the photo within ${TRACE_TOKEN_TTL_SECONDS / 60} minutes with this command, with the path of the photo file in place of PHOTO:\n\n${command}\n\nThe command prints the status. With 200, scan-photo.jpg shows the outlines on the photo, named t1, t2 and on, as read_photo_scan names them. Show it to the person and ask which outlines are right, then call read_photo_scan with scan ${scan} and cut pockets only from those. With another status, the file holds the reason. A 503 that says no upstreams available means that the service is starting, and one that says try again later means that it is busy: run the same command again after 20 seconds. When the reference card is not a bank card, add -F cardLongMm=<mm> -F cardShortMm=<mm>. To keep the holes through a tool, add -F keepHoles=true. The command sends one photo: call start_photo_upload again for the next one.`;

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
    }
  );

  if (traceServer() === null) return;
  server.registerTool(
    'start_photo_upload',
    {
      title: 'Send a photo file to a photo scan',
      description: START_PHOTO_UPLOAD_DESCRIPTION,
      inputSchema: startPhotoUploadInput,
      outputSchema: startPhotoUploadData,
      annotations: {
        title: 'Send a photo file to a photo scan',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ scan }, ctx) => {
      // The door passes the request on, with its forwarded address.
      const address = ctx.http?.req ? getClientIP(ctx.http.req) : 'unknown';
      const minted = await uploadToken(scan, address);
      if (!minted.ok) return toolFailure(minted.error.reason, minted.error.text);
      const upload = minted.value;
      await warm(upload.server, upload.token);
      const url = `${upload.server.url}/photo`;
      const command = uploadCommand(url, upload.token);
      return {
        content: [text(uploadText(scan, command))],
        structuredContent: {
          scan,
          url,
          token: upload.token,
          expiresInSeconds: TRACE_TOKEN_TTL_SECONDS,
          command,
        },
      };
    }
  );
}
