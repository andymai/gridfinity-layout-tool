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

export const PHOTO_SKETCH_LIMITS = {
  /** The long side of a photo, in px, as an assistant sees it. Under `PHOTO_SCAN_LIMITS.SIZE`, which a read can show. */
  SIDE: 8_000,
  POINTS: 400,
  LENGTH_MM: 5_000,
} as const;

const pixel = z.number().min(0).max(PHOTO_SKETCH_LIMITS.SIDE);
const point = z.tuple([pixel, pixel]);

export const addPhotoOutlinesInput = z
  .object({
    scan: z.string().regex(PHOTO_SCAN_ID).describe('The scan id that start_photo_scan gave.'),
    width: z
      .number()
      .int()
      .min(16)
      .max(PHOTO_SKETCH_LIMITS.SIDE)
      .describe('The width in px of the photo as you see it. Every point is in these px.'),
    height: z.number().int().min(16).max(PHOTO_SKETCH_LIMITS.SIDE).describe('Its height in px.'),
    tools: z
      .array(
        z
          .object({
            outline: z
              .array(point)
              .min(3)
              .max(PHOTO_SKETCH_LIMITS.POINTS)
              .describe(
                'The edge of one tool as [x, y] points in order round it, x from the left and y from the top. 30 to 80 points, closer together where the edge curves.'
              ),
          })
          .strict()
      )
      .min(1)
      .max(PHOTO_SCAN_LIMITS.TOOLS),
    scale: z
      .object({
        a: point.describe('One end of a length that you know, in px.'),
        b: point.describe('The other end.'),
        lengthMm: z.number().min(1).max(PHOTO_SKETCH_LIMITS.LENGTH_MM),
      })
      .strict()
      .optional()
      .describe(
        'Two points in the photo and the real distance between them in mm: two marks of a tape or ruler, the long side of a bank card (85.6), or a tool whose length the person gave. Without it the sizes stay in px of the photo.'
      ),
  })
  .strict()
  .refine(
    ({ width, height, tools, scale }) =>
      [...tools.flatMap((tool) => tool.outline), ...(scale ? [scale.a, scale.b] : [])].every(
        ([x, y]) => x <= width && y <= height
      ),
    { message: 'Every point lies inside the photo: x up to width, y up to height.' }
  );
export type AddPhotoOutlinesInput = z.infer<typeof addPhotoOutlinesInput>;

export const ADD_PHOTO_OUTLINES_DESCRIPTION = `Add outlines that you drew yourself to an open photo scan, when the person gave you the photo and you can see it. The app never gets the photo: you look at it, find each tool, and give the edge of each as points in px of the photo. Leave out the surface, the tape or ruler, a hand and a shadow. Give a scale when the photo shows a known length, such as two marks of a tape measure that lies flat beside the tool, measured along the tape. The app draws each outline smooth, adds them to the scan as one photo, and answers as read_photo_scan does, with a trace id for each tool and a picture of the outlines. Show the picture to the person and ask whether each outline is right before you cut a pocket from it. An outline by eye is off by a millimetre or more, so set a clearance on the pocket. A scan takes up to ${PHOTO_SCAN_LIMITS.PHOTOS} photos and up to ${PHOTO_SCAN_LIMITS.TOOLS} tools in each. When the person can use the app's page instead, the link of start_photo_scan traces more exactly.`;

export const START_PHOTO_SCAN_DESCRIPTION = `Open a photo scan: a page of the app where the person photographs tools on a sheet of paper, a printed calibration sheet, a baseplate or next to a bank card, and the app traces each tool to its outline in mm. The person reviews the outlines on that page and removes a wrong one before the page sends them, and can send up to ${PHOTO_SCAN_LIMITS.PHOTOS} photos. The page traces on their device, or on the app's GPU server when their setting allows it. The scan lasts ${PHOTO_SCAN_LIMITS.MINUTES} minutes. Returns the link and a QR code of it for a phone. Give the person the link, ask them to tell you when the page has sent the photos, then call read_photo_scan.`;

export const READ_PHOTO_SCAN_DESCRIPTION =
  'Read the outlines that the page of a photo scan sent, as the person kept them in the review. Returns each photo with the long and the short side of each tool, a trace id for each tool, and a picture of the outlines with their ids. To cut a pocket that holds a tool, give design_bin a new pocket of shape path with that trace. A photo shows no thickness, so ask the person how thick each tool is before you set the depth of its pocket.';
