import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { __resetForTests } from '@/shared/pwa/staleRecovery';
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';
import { ErrorBoundary } from '@/shell/ErrorBoundary/ErrorBoundary';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  captureException: vi.fn(),
}));

const reload = vi.fn();
const realLocation = window.location;

function openPart(message: string) {
  const Part = lazyWithRetry(() => Promise.reject(new SyntaxError(message)), 0);
  return render(
    <ErrorBoundary>
      <Suspense fallback={<div>Loading part</div>}>
        <Part />
      </Suspense>
    </ErrorBoundary>
  );
}

describe('ErrorBoundary when Safari does not find an imported binding', () => {
  beforeEach(() => {
    resetAllStores();
    sessionStorage.clear();
    __resetForTests();
    reload.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}'))
    );
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: realLocation.href, origin: realLocation.origin, reload },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sessionStorage.clear();
    __resetForTests();
  });

  it('reloads one time, then shows the load error screen when the error returns', async () => {
    const message = "Importing binding name 'useLayoutStore' is not found.";
    const firstVisit = openPart(message);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.getByText('Loading part')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    firstVisit.unmount();
    __resetForTests();
    openPart(message);

    expect(await screen.findByText('A part of the app did not load')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(reload).toHaveBeenCalledOnce();
  });
});
