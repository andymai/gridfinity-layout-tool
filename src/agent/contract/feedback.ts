/**
 * Why an answer got a thumbs down. The values go to the trace as they are, so
 * a new one is a new value in the trace data.
 */
export const FEEDBACK_REASONS = ['wrong', 'not_asked', 'too_long', 'other'] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export const FEEDBACK_NOTE_MAX = 280;

export interface FeedbackDetail {
  readonly reason?: FeedbackReason;
  readonly note?: string;
}

/** A detail as the server takes it, or null when it says nothing. */
export function feedbackDetail(detail: FeedbackDetail): FeedbackDetail | null {
  const note = detail.note?.trim().slice(0, FEEDBACK_NOTE_MAX);
  if (!detail.reason && !note) return null;
  return { ...(detail.reason ? { reason: detail.reason } : {}), ...(note ? { note } : {}) };
}
