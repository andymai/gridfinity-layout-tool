import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReturnTab } from '.';

const at = (path: string): void => window.history.replaceState(null, '', path);

describe('ReturnTab', () => {
  it('gives no address of another site', () => {
    at(`${window.location.origin}//evil.example/?supporter=paid`);
    render(<ReturnTab kind="paid" />);
    const link = screen.getByRole<HTMLAnchorElement>('link');
    expect(link.origin).toBe(window.location.origin);
    at('/');
  });

  it.each([
    ['paid', 'Thank you for your support'],
    ['cancelled', 'No payment was made'],
    ['signedIn', 'You are signed in'],
  ] as const)('says what happened after %s, and where to go on', (kind, title) => {
    render(<ReturnTab kind={kind} />);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('go back to the one where you were');
  });

  // The maker can press Cancel in the app and still pay here, and then nothing waits there.
  it.each(['trace', 'question', '<b>'])(
    'promises no work in the other tab, also when %s waited for the payment',
    (waits) => {
      at(`/designer?supporter=paid&waits=${encodeURIComponent(waits)}`);
      render(<ReturnTab kind="paid" />);
      const main = screen.getByRole('main');
      expect(main).toHaveTextContent('Your Supporter time shows there.');
      expect(main).not.toHaveTextContent(/is traced|is answered/);
      at('/');
    }
  );

  it('gives the tool of the address to a maker whose other tab is gone', () => {
    at('/designer?id=d-1&supporter=paid');
    render(<ReturnTab kind="paid" />);
    expect(screen.getByRole('link', { name: 'Or open the app here' })).toHaveAttribute(
      'href',
      '/designer?id=d-1'
    );
  });
});
