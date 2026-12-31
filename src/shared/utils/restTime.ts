/** The time in the reader's own zone. The server's day starts at a UTC midnight, which is a time of this day for many. */
export const restTime = (locale: string, at: number): string =>
  // A line must not break between "4:00" and "PM".
  new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(at).replace(/\s/gu, '\u00A0');
