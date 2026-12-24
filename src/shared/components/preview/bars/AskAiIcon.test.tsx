import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { AskAiIcon } from './AskAiIcon';

it('is hidden from a screen reader, which has the label', () => {
  const { container } = render(<AskAiIcon />);
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});
