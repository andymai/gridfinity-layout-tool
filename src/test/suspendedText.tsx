import { Suspense, use, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, vi } from 'vitest';

const fontThatNeverLoads = new Promise<never>(() => {});

export const SuspendedText = vi.fn((_props: object): null => use(fontThatNeverLoads));

export function expectPageStaysWhileFontLoads(labels: ReactElement): HTMLElement {
  SuspendedText.mockClear();
  const { container } = render(
    <Suspense fallback={<p>Blank page</p>}>
      <p>Page</p>
      {labels}
    </Suspense>
  );
  expect(SuspendedText).toHaveBeenCalled();
  expect(screen.queryByText('Blank page')).not.toBeInTheDocument();
  expect(screen.getByText('Page')).toBeVisible();
  return container;
}
