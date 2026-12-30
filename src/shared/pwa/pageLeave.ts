const LEAVE_WAIT_MS = 30_000;

let leaving: Promise<void> | null = null;
let endLeaving = (): void => {};
let leaveTimer: ReturnType<typeof setTimeout> | undefined;

function noteLeaving(): void {
  leaving ??= new Promise((resolve) => {
    endLeaving = () => {
      leaving = null;
      resolve();
    };
  });
  clearTimeout(leaveTimer);
  const startWaitAfterPrompt = (): void => {
    leaveTimer = setTimeout(endLeaving, LEAVE_WAIT_MS);
  };
  leaveTimer = setTimeout(startWaitAfterPrompt, 0);
}

function opensInThisTab(event: MouseEvent): boolean {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return false;
  if (!(event.target instanceof Element)) return false;
  const link = event.target.closest<HTMLAnchorElement>('a[href]:not([href^="#"], [download])');
  return link !== null && (link.target === '' || link.target === '_self');
}

function noteLinkClickWithoutBeforeunload(event: MouseEvent): void {
  if (opensInThisTab(event)) noteLeaving();
}

if (typeof window !== 'undefined') {
  window.addEventListener('click', noteLinkClickWithoutBeforeunload);
}

export async function watchLeaving<T>(load: Promise<T>): Promise<T> {
  if (typeof window === 'undefined') return load;
  const onBeforeUnload = (): void => noteLeaving();
  window.addEventListener('beforeunload', onBeforeUnload);
  try {
    return await load;
  } finally {
    window.removeEventListener('beforeunload', onBeforeUnload);
  }
}

export async function whilePageStays(step: () => Promise<boolean>): Promise<boolean> {
  for (;;) {
    await leaving;
    const result = await step();
    if (leaving === null) return result;
  }
}

/** Tells when the person stays after the browser asked about edits that are not stored. */
export function watchLeaveCancel(): {
  readonly cancelled: Promise<void>;
  readonly stop: () => void;
} {
  const watch = new AbortController();
  const cancelled = new Promise<void>((resolve) => {
    const onPrompt = (event: Event): void => {
      setTimeout(() => {
        if (event.defaultPrevented) resolve();
      }, 0);
    };
    window.addEventListener('beforeunload', onPrompt, { signal: watch.signal });
  });
  return { cancelled, stop: () => watch.abort() };
}

export function __resetPageLeaveForTests(): void {
  clearTimeout(leaveTimer);
  leaving = null;
}
