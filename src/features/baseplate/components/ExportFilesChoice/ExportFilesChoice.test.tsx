import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportFilesChoice } from '@/features/baseplate/components/ExportFilesChoice';

const project = (): HTMLElement => screen.getByRole('radio', { name: 'One project' });
const pieces = (): HTMLElement => screen.getByRole('radio', { name: 'One per piece' });

describe('ExportFilesChoice', () => {
  it('says what the project holds, and that the print guide is not in it', async () => {
    const onChange = vi.fn();
    render(<ExportFilesChoice format="3mf" oneProject onChange={onChange} />);
    expect(project()).toBeChecked();
    expect(
      screen.getByText(
        'All parts in one file. Arrange them in your slicer. The print guide comes only with one file per piece.'
      )
    ).toBeInTheDocument();

    await userEvent.click(pieces());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('says that one file per piece comes as a ZIP', async () => {
    const onChange = vi.fn();
    render(<ExportFilesChoice format="3mf" oneProject={false} onChange={onChange} />);
    expect(pieces()).toBeChecked();
    expect(screen.getByText('You get a ZIP with a print guide.')).toBeInTheDocument();

    pieces().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(['stl', 'step'] as const)(
    'says how to get a project while the format is %s',
    (format) => {
      render(<ExportFilesChoice format={format} oneProject onChange={vi.fn()} />);
      expect(project()).toBeDisabled();
      expect(pieces()).toBeChecked();
      expect(
        screen.getByText('You get a ZIP with a print guide. Pick 3MF for one file with all pieces.')
      ).toBeInTheDocument();
    }
  );
});
