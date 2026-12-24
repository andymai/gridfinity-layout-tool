import { Suspense, use } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useQuietChrome } from './useQuietChrome';

const chrome = (): string | undefined => document.documentElement.dataset.chrome;

function Page({ pending }: { readonly pending: Promise<string> | null }) {
  useQuietChrome();
  return <p>{pending ? use(pending) : 'ready'}</p>;
}

describe('useQuietChrome', () => {
  it('marks the document only while a page that asked for it is open', () => {
    const { unmount } = renderHook(() => useQuietChrome());
    expect(chrome()).toBe('quiet');
    unmount();
    expect(chrome()).toBeUndefined();
  });

  it('stays on while the page suspends to load more code', async () => {
    let finish: (text: string) => void = () => {};
    const pending = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const tree = (value: Promise<string> | null) => (
      <Suspense fallback="loading">
        <Page pending={value} />
      </Suspense>
    );
    const { rerender } = render(tree(null));

    await act(async () => rerender(tree(pending)));
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(chrome()).toBe('quiet');

    await act(async () => finish('loaded'));
    expect(screen.getByText('loaded')).toBeInTheDocument();
    expect(chrome()).toBe('quiet');
  });

  it('stays on when one page that asked for it replaces another', () => {
    const { rerender, unmount } = render(<Page key="bins" pending={null} />);
    rerender(<Page key="baseplate" pending={null} />);
    expect(chrome()).toBe('quiet');
    unmount();
    expect(chrome()).toBeUndefined();
  });
});
