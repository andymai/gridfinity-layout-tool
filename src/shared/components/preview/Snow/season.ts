import { useEffect, useState } from 'react';

const LONGEST_TIMEOUT_MS = 2 ** 31 - 1;

/** 1 December through 15 January, each year, on the user's own clock. */
export function isSnowSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 15);
}

/** When `isSnowSeason` next changes. */
export function nextSeasonChange(now: Date = new Date()): Date {
  const year = now.getFullYear();
  if (now.getMonth() === 11) return new Date(year + 1, 0, 16);
  return isSnowSeason(now) ? new Date(year, 0, 16) : new Date(year, 11, 1);
}

export function useSnowSeason(): boolean {
  const [inSeason, setInSeason] = useState(() => isSnowSeason());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = (): void => {
      const left = nextSeasonChange().getTime() - Date.now();
      timer = setTimeout(
        () => {
          setInSeason(isSnowSeason());
          wait();
        },
        Math.min(left, LONGEST_TIMEOUT_MS)
      );
    };
    wait();
    return () => clearTimeout(timer);
  }, []);
  return inSeason;
}
