// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReturnTabModule from '@/shared/supporter/returnTab';
import { runReturnTabBoot } from './returnTabBoot';

const told = vi.hoisted(() => vi.fn());
vi.mock('@/shared/supporter/returnTab', async (importOriginal) => ({
  ...(await importOriginal<typeof ReturnTabModule>()),
  announceReturn: told,
}));

describe('runReturnTabBoot', () => {
  const close = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('close', close);
    document.body.innerHTML = '<div id="root"></div>';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('tells the tab that waits before it closes, and stays readable where no script may close it', async () => {
    close.mockImplementation(() => expect(told).toHaveBeenCalledExactlyOnceWith('cancelled'));
    await act(() => runReturnTabBoot('cancelled'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'No payment was made' })).toBeInTheDocument();
  });
});
