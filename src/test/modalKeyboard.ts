import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, vi, type Mock } from 'vitest';

/**
 * Asserts what the keyboard must do in the open modal: focus starts inside it,
 * a key does not reach the app's shortcuts on `window`, and Escape from a
 * control inside it closes it once. The key goes to the focused element, as in
 * a browser: an Escape fired on `document` passes in a modal whose content
 * stops the key on its way up.
 */
export async function expectModalHoldsKeyboard(onClose: Mock): Promise<void> {
  const user = userEvent.setup();
  const modal = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].at(-1);
  expect(modal).toBeDefined();
  expect(modal?.contains(document.activeElement)).toBe(true);

  const reachedWindow = vi.fn();
  window.addEventListener('keydown', reachedWindow);
  try {
    await user.keyboard('d');
    expect(reachedWindow).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('keydown', reachedWindow);
  }

  act(() => modal?.querySelector<HTMLElement>('button:not([disabled])')?.focus());
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
}
