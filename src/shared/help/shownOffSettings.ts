/** A setting that the open design or plate cannot use now. */
export interface OffSetting {
  readonly reason: string;
  /** The control to change first, where the setting itself does not show. */
  readonly at?: string;
  /** Its row in there, where `at` is a whole section. */
  readonly mark?: string;
}
type OffReader = () => (id: string) => OffSetting | null;

let readOff: OffReader | null = null;

/** Which settings are off in the panel that shows, by their help entry id. No panel knows of none. */
export function shownOffSettings(): (id: string) => OffSetting | null {
  return readOff?.() ?? (() => null);
}

/** A settings panel gives its reasons while it shows. */
export function showOffSettings(reader: OffReader): () => void {
  readOff = reader;
  return () => {
    if (readOff === reader) readOff = null;
  };
}
