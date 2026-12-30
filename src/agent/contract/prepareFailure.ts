/** A design change that threw: only the bin designer prepares those, so it is on screen. */
export const PREPARE_FAILED =
  'The app had an error while it prepared this change, so it shows no card and nothing changed. The bin designer is on screen, so do not ask the reader to open a design. Tell the reader that the app could not prepare the change, and give the steps to make it in the panel.';
/** As `PREPARE_FAILED`, for the tools that can throw with any part of the app on screen. */
export const PREPARE_FAILED_GENERAL =
  'The app had an error while it prepared this card, so it shows no card and nothing changed. The error is in the app, so do not ask the reader to open another layout or design, and do not propose it again in this answer. Tell the reader that the app could not prepare it, and give the steps to do it by hand in the app.';

/** Both texts tell the model what to say, so the reader never sees one. */
export const isPrepareFailure = (reason: unknown): boolean =>
  reason === PREPARE_FAILED || reason === PREPARE_FAILED_GENERAL;
