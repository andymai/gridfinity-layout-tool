import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { CopySettingsIcon } from './CopySettingsIcon';

it('is hidden from screen readers and takes a class', () => {
  const { container } = render(<CopySettingsIcon className="text-content-secondary" />);
  const icon = container.querySelector('svg');
  expect(icon).toHaveAttribute('aria-hidden', 'true');
  expect(icon).toHaveClass('text-content-secondary');
});
