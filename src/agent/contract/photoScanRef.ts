const SCAN_ID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

/** The id of a scan is the token of its page, so `/scan/<id>` opens it. */
export const PHOTO_SCAN_ID = new RegExp(`^${SCAN_ID}$`);

/** `<scan>.p<photo>.t<tool>`, with the numbers from 1. */
export const SCAN_TRACE_REF = new RegExp(`^(${SCAN_ID})\\.p(\\d{1,2})\\.t(\\d{1,2})$`);
export const SCAN_TRACE_REF_PART = `${SCAN_ID}\\.p\\d{1,2}`;

export const PHOTO_TRACE_REF = new RegExp(`^(?:[0-9a-f]{6}|${SCAN_TRACE_REF_PART})\\.t\\d{1,2}$`);
