// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstFileStep } from './FirstFileStep';
import { useFirstFileStep } from './useFirstFileStep';

vi.mock('./useFirstFileStep', () => ({ useFirstFileStep: vi.fn() }));

const openExport = vi.fn();
const dismiss = vi.fn();

describe('FirstFileStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useFirstFileStep).mockReturnValue({ visible: true, openExport, dismiss });
  });

  it('is a named region with both actions', () => {
    render(<FirstFileStep />);
    expect(
      screen.getByRole('region', { name: 'This app also makes the print files' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get the print files' }));
    expect(openExport).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('renders nothing while it is not visible', () => {
    vi.mocked(useFirstFileStep).mockReturnValue({ visible: false, openExport, dismiss });
    const { container } = render(<FirstFileStep />);
    expect(container).toBeEmptyDOMElement();
  });
});
