import { useInsertionEffect } from 'react';

/**
 * Neutral controls while the calling page is open; themes.css holds the values.
 *
 * Set on `<html>` because dialogs and menus render outside the page, and because
 * the accent tints are mixed from the accent at the root. An insertion effect,
 * because React undoes a layout effect whenever the page suspends, which flashes
 * the accent colors.
 */
export function useQuietChrome(): void {
  useInsertionEffect(() => {
    const { dataset } = document.documentElement;
    dataset.chrome = 'quiet';
    return () => {
      delete dataset.chrome;
    };
  }, []);
}
