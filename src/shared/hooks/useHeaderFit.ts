import { useLayoutEffect, useRef, useState } from 'react';
import type { RefCallback } from 'react';

/**
 * The classes of a header's right row when one of its children is a fitted
 * part. The row takes the width that the controls at its left leave, so the
 * part gives up room before a document name does. At the part's last form the
 * row is rigid again, and the name truncates.
 */
export const HEADER_FIT_ROW =
  'flex shrink-0 items-center justify-end gap-1 [&>*]:shrink-0 has-[[data-fit-open]]:min-w-0 has-[[data-fit-open]]:flex-1';

export interface HeaderFit {
  /** A callback ref, so the fit starts when the part mounts later than the hook. */
  readonly part: RefCallback<HTMLDivElement>;
  /** 0 is the fullest form, `forms - 1` the smallest. */
  readonly form: number;
}

interface Measured {
  key: string;
  widths: (number | undefined)[];
}

function span(row: HTMLElement): number {
  let left = Infinity;
  let right = -Infinity;
  for (const child of row.children) {
    const box = child.getBoundingClientRect();
    if (box.width === 0) continue;
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
  }
  return right > left ? right - left : 0;
}

function roomFor(row: HTMLElement): number {
  const header = row.parentElement;
  const before = row.previousElementSibling;
  const right = row.getBoundingClientRect().right;
  if (!header) return row.clientWidth;
  if (!before) return right - header.getBoundingClientRect().left;
  const gap = Number.parseFloat(getComputedStyle(header).columnGap) || 0;
  return right - before.getBoundingClientRect().right - gap;
}

/**
 * Picks the fullest of `forms` forms of a header part that fits its row. The
 * part is a child of the row. `key` names all that changes a form's width,
 * such as the language.
 */
export function useHeaderFit(forms: number, key: string): HeaderFit {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [form, setForm] = useState(0);
  const measured = useRef<Measured>({ key, widths: [] });

  useLayoutEffect(() => {
    const row = el?.parentElement;
    if (!el || !row || typeof ResizeObserver === 'undefined') return;

    const fit = (): void => {
      const own = el.getBoundingClientRect().width;
      // No layout, as in a test environment.
      if (own === 0) return;
      const known = measured.current.widths[form];
      // A form that changed width, such as after a font loads, makes each kept width stale.
      const stale = known !== undefined && Math.abs(known - own) > 0.5;
      if (measured.current.key !== key || stale) measured.current = { key, widths: [] };
      const { widths } = measured.current;
      widths[form] = own;
      const others = span(row) - own;
      const room = roomFor(row);
      let next = forms - 1;
      for (let candidate = 0; candidate < forms; candidate++) {
        const width = widths[candidate];
        // A form with no width yet gets its turn, so the next pass can measure it.
        if (width === undefined || others + width <= room + 0.5) {
          next = candidate;
          break;
        }
      }
      if (next !== form) setForm(next);
    };

    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(row);
    sizes.observe(el);
    if (row.parentElement) sizes.observe(row.parentElement);
    if (row.previousElementSibling) sizes.observe(row.previousElementSibling);
    // A neighbour in the row can change width with no resize of the row.
    const changes = new MutationObserver(fit);
    changes.observe(row, { childList: true, subtree: true, characterData: true });
    return () => {
      sizes.disconnect();
      changes.disconnect();
    };
  }, [el, form, forms, key]);

  return { part: setEl, form };
}
