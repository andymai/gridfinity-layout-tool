export const MISSING_DATABASE_MESSAGE = 'This browser does not provide IndexedDB';

export class MissingDatabaseError extends Error {
  override readonly name = 'MissingDatabaseError';

  constructor() {
    super(MISSING_DATABASE_MESSAGE);
  }
}

export function isDatabaseMissing(): boolean {
  return typeof indexedDB === 'undefined';
}
