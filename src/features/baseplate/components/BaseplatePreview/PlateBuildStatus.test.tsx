import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PlateBuildStatus } from './PlateBuildStatus';

it('says how long a build takes once it is not quick', () => {
  const { rerender } = render(<PlateBuildStatus text="Building" elapsedSec={2} />);
  expect(screen.getByRole('status')).toHaveTextContent(/^Building$/);
  rerender(<PlateBuildStatus docked text="Building" elapsedSec={14} />);
  expect(screen.getByRole('status')).toHaveTextContent(/^Building.*14/);
});
