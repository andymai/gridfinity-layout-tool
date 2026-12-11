import { z } from 'zod';
import { PHOTO_SCALES } from './photoOutlines';
import { PHOTO_SCAN_ID } from './photoScanRef';

export const PHOTO_SCAN_LIMITS = {
  PHOTOS: 8,
  TOOLS: 12,
  MINUTES: 30,
  SIZE: 10_000,
} as const;

export const PAGE_STEPS = ['opened', 'photo', 'review'] as const;
export type PageStep = (typeof PAGE_STEPS)[number];

export const startPhotoScanInput = z.object({}).strict();

export const startPhotoScanData = z.object({
  scan: z.string().describe('The id of the scan, for read_photo_scan.'),
  link: z.string().describe('The page where the person takes and reviews the photos.'),
  expiresInMinutes: z.number().int().describe('How long the scan stays open.'),
});
export type StartPhotoScanData = z.infer<typeof startPhotoScanData>;

export const readPhotoScanInput = z
  .object({
    scan: z.string().regex(PHOTO_SCAN_ID).describe('The scan id that start_photo_scan gave.'),
  })
  .strict();
export type ReadPhotoScanInput = z.infer<typeof readPhotoScanInput>;

const size = z.number().min(0).max(PHOTO_SCAN_LIMITS.SIZE);

const scanTool = z.object({
  id: z.string().describe('t1, t2 and on, in the order of the page.'),
  trace: z.string().describe('The trace of a new pocket of shape path in design_bin.'),
  long: size.describe(
    'The long side of the tool as it lies: mm, or units of the photo when it has no scale.'
  ),
  short: size.describe('The short side, in the same units.'),
  holes: z.number().int().min(0).describe('Holes through the tool, which the pocket ignores.'),
});

const scanPhoto = z.object({
  id: z.string().describe('p1, p2 and on, in the order that the person sent them.'),
  units: z.enum(['mm', 'photo']),
  scale: z
    .enum(PHOTO_SCALES)
    .nullable()
    .describe('What in the photo gave the mm, or null when the page did not say.'),
  tools: z.array(scanTool),
});
export type ScanPhoto = z.infer<typeof scanPhoto>;

export const readPhotoScanData = z.object({
  scan: z.string(),
  expiresInMinutes: z.number().int().describe('How long the scan stays open.'),
  page: z
    .enum(PAGE_STEPS)
    .nullable()
    .describe(
      'Where the page is after the last photo that it sent: opened, photo (taken) or review. Null when it shows nothing new.'
    ),
  photos: z.array(scanPhoto),
});
export type ReadPhotoScanData = z.infer<typeof readPhotoScanData>;

export const startPhotoUploadInput = z
  .object({
    scan: z.string().regex(PHOTO_SCAN_ID).describe('The scan id that start_photo_scan gave.'),
  })
  .strict();
export type StartPhotoUploadInput = z.infer<typeof startPhotoUploadInput>;

export const startPhotoUploadData = z.object({
  scan: z.string(),
  url: z.string().describe("The app's trace service, which takes the photo."),
  token: z.string().describe('The bearer token for one photo of this scan.'),
  expiresInSeconds: z.number().int().describe('How long the token holds.'),
  command: z.string().describe('The curl command that sends the photo, with PHOTO for its path.'),
});
export type StartPhotoUploadData = z.infer<typeof startPhotoUploadData>;

export const START_PHOTO_UPLOAD_DESCRIPTION = `Send one photo file from this computer to an open photo scan, when you can run a shell command and the person has the photo as a file. Returns a curl command for one photo. The app's trace service traces the photo as the scan page does, adds the outlines to the scan, and answers with a picture of the outlines on the photo. The service does not keep the photo: only the outlines reach the scan. Show the picture to the person and ask which outlines are right, then call read_photo_scan and cut pockets only from those. When you cannot run a command, give the person the link of start_photo_scan.`;

export const START_PHOTO_SCAN_DESCRIPTION = `Open a photo scan: a page of the app where the person photographs tools on a sheet of paper, a printed calibration sheet, a baseplate or next to a bank card, and the app traces each tool to its outline in mm. The person reviews the outlines on that page and removes a wrong one before the page sends them, and can send up to ${PHOTO_SCAN_LIMITS.PHOTOS} photos. The page traces on their device, or on the app's GPU server when their setting allows it. The scan lasts ${PHOTO_SCAN_LIMITS.MINUTES} minutes. Returns the link and a QR code of it for a phone. Give the person the link, ask them to tell you when the page has sent the photos, then call read_photo_scan.`;

export const READ_PHOTO_SCAN_DESCRIPTION =
  'Read the outlines that the page of a photo scan sent, as the person kept them in the review. Returns each photo with the long and the short side of each tool, a trace id for each tool, and a picture of the outlines with their ids. To cut a pocket that holds a tool, give design_bin a new pocket of shape path with that trace. A photo shows no thickness, so ask the person how thick each tool is before you set the depth of its pocket.';
