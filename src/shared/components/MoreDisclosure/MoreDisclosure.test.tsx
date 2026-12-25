import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MoreDisclosure } from './MoreDisclosure';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('MoreDisclosure', () => {
  it('starts closed with default values and opens on click', () => {
    render(
      <MoreDisclosure>
        <input aria-label="Depth" />
      </MoreDisclosure>
    );
    const button = screen.getByRole('button', { name: /common\.more/ });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('auto-opens when values are non-default, but can still be closed', () => {
    render(
      <MoreDisclosure nonDefault>
        <input aria-label="Depth" />
      </MoreDisclosure>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('re-opens when values move off the defaults while closed', () => {
    const { rerender } = render(
      <MoreDisclosure nonDefault={false}>
        <input aria-label="Depth" />
      </MoreDisclosure>
    );
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
    rerender(
      <MoreDisclosure nonDefault>
        <input aria-label="Depth" />
      </MoreDisclosure>
    );
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the summary and dot only while closed and non-default', () => {
    render(
      <MoreDisclosure nonDefault summary="2 sides">
        <input aria-label="Depth" />
      </MoreDisclosure>
    );
    // Auto-opened: neither summary nor dot while the values are visible.
    expect(screen.queryByText('2 sides')).not.toBeInTheDocument();
    expect(screen.queryByTestId('more-modified-dot')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('2 sides')).toBeInTheDocument();
    expect(screen.getByTestId('more-modified-dot')).toBeInTheDocument();
  });

  it('keeps children mounted but inert while closed', () => {
    render(
      <MoreDisclosure>
        <input aria-label="Depth" data-help-target="bd-test-depth" />
      </MoreDisclosure>
    );
    const region = document.querySelector('[inert]');
    expect(region).not.toBeNull();
    expect(region?.querySelector('[data-help-target="bd-test-depth"]')).not.toBeNull();
  });

  it('opens itself when a help jump targets a descendant', () => {
    render(
      <MoreDisclosure>
        <input aria-label="Depth" data-help-target="bd-test-depth" />
      </MoreDisclosure>
    );
    fireEvent(window, new CustomEvent('help-jump:any', { detail: { controlId: 'bd-test-depth' } }));
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('ignores a help jump targeting elsewhere', () => {
    render(
      <MoreDisclosure>
        <input aria-label="Depth" data-help-target="bd-test-depth" />
      </MoreDisclosure>
    );
    fireEvent(window, new CustomEvent('help-jump:any', { detail: { controlId: 'bd-other' } }));
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    [undefined, 'true'],
    [false, 'false'],
  ])('with opensFolds %s, a jump to the section around it leaves it at %s', (opensFolds, open) => {
    render(
      <div data-help-target="bd-section">
        <MoreDisclosure>
          <input aria-label="Depth" />
        </MoreDisclosure>
      </div>
    );
    const detail = { controlId: 'bd-section', opensFolds };
    fireEvent(window, new CustomEvent('help-jump:any', { detail }));
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', open);
  });

  it('opens for a control inside it, also for a jump that opens no other folds', () => {
    render(
      <MoreDisclosure>
        <input aria-label="Depth" data-help-target="bd-test-depth" />
      </MoreDisclosure>
    );
    const detail = { controlId: 'bd-test-depth', opensFolds: false };
    fireEvent(window, new CustomEvent('help-jump:any', { detail }));
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('follows a parent that controls it, and asks the parent to change', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <MoreDisclosure label="Placement" open={false} onOpenChange={onOpenChange}>
        <div>Inside</div>
      </MoreDisclosure>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Placement' }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: 'Placement' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );

    rerender(
      <MoreDisclosure label="Placement" open onOpenChange={onOpenChange}>
        <div>Inside</div>
      </MoreDisclosure>
    );
    expect(screen.getByRole('button', { name: 'Placement' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('shows a badge beside its label', () => {
    render(
      <MoreDisclosure label="Placement" badge={<span>2 warnings</span>}>
        <div>Inside</div>
      </MoreDisclosure>
    );
    expect(screen.getByText('2 warnings')).toBeInTheDocument();
  });
});
