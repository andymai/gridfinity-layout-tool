export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * How many calls a request counts as against the daily cap. A design_bins call
 * does the work of one design_bin call for each design.
 */
export function callWeight(body: unknown, most: number): number {
  const message = record(body);
  const params = record(message?.params);
  if (message?.method !== 'tools/call' || params?.name !== 'design_bins') return 1;
  const designs = record(params.arguments)?.designs;
  return Array.isArray(designs) ? Math.min(Math.max(designs.length, 1), most) : 1;
}

/** The product token of a User-Agent, such as `python-httpx/0.28.1`, or `other`. */
export function clientToken(userAgent: string | undefined): string {
  const match = /^[A-Za-z][\w.-]{0,39}(?:\/[\w.-]{1,20})?/.exec(userAgent ?? '');
  return match ? match[0] : 'other';
}
