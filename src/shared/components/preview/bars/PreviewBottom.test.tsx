import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PreviewBottom } from './PreviewBottom';

it('holds the status, the notice, the tools and the corner', () => {
  render(<PreviewBottom status="Building" notice="Notice" tools="Tools" corner="Fit" />);
  for (const text of ['Building', /Notice/, /Tools/, 'Fit']) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
});

it('keeps the corner when something else has the rest of the bottom', () => {
  render(<PreviewBottom taken status="Building" tools="Tools" corner="Fit" />);
  expect(screen.getByText('Building')).toBeInTheDocument();
  expect(screen.getByText('Fit')).toBeInTheDocument();
  expect(screen.queryByText('Tools')).toBeNull();
});

it('marks all of the status as taken, so the bar of a selected part stays clear of it', () => {
  render(
    <PreviewBottom
      status={
        <>
          <span>Building</span>
          <span>About 1h</span>
        </>
      }
    />
  );
  const taken = screen.getByText('Building').closest('[data-at-bottom]');
  expect(taken).toContainElement(screen.getByText('About 1h'));
});

it('puts the build message last in a narrow preview, and cuts it short', () => {
  render(
    <PreviewBottom
      status={
        <>
          <span role="status">Building</span>
          <span>About 1h</span>
        </>
      }
    />
  );
  const row = screen.getByRole('status').parentElement;
  expect(row).toHaveClass(
    '@max-[720px]:flex-row',
    '@max-[720px]:[&>[role=status]]:order-last',
    '@max-[720px]:[&>[role=status]]:basis-24'
  );
});
