import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportFilesChoice } from '@/features/baseplate/components/ExportFilesChoice';
import type { PlateContents } from '@/features/baseplate/utils/plateContents';

const PIECES_ONLY: PlateContents = { pieces: 4, stacks: 0, keys: 0, clips: 0, strips: 0 };
const allInOne = (): HTMLElement => screen.getByRole('radio', { name: 'One file with everything' });
const pieces = (): HTMLElement => screen.getByRole('radio', { name: 'One file per piece' });

describe('ExportFilesChoice', () => {
  it('names what the one file holds, and that the print guide is not in it', async () => {
    const onChange = vi.fn();
    render(
      <ExportFilesChoice
        format="3mf"
        oneProject
        contents={{ ...PIECES_ONLY, keys: 14, strips: 1 }}
        onChange={onChange}
      />
    );
    expect(allInOne()).toBeChecked();
    expect(
      screen.getByText(
        'In the file: 4 pieces, 14 puzzle keys, and 1 margin strip. Arrange them in your slicer. The print guide comes only with one file per piece.'
      )
    ).toBeInTheDocument();

    await userEvent.click(pieces());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each<[string, PlateContents]>([
    ['4 pieces', PIECES_ONLY],
    ['4 pieces and 46 snap clips', { ...PIECES_ONLY, clips: 46 }],
    ['1 stack and 2 margin strips', { ...PIECES_ONLY, pieces: 0, stacks: 1, strips: 2 }],
  ])('leaves out what the plate does not have: %s', (words, contents) => {
    render(<ExportFilesChoice format="3mf" oneProject contents={contents} onChange={vi.fn()} />);
    expect(screen.getByText(new RegExp(`^In the file: ${words}\\. `))).toBeInTheDocument();
  });

  it('says that one file per piece comes as a ZIP', async () => {
    const onChange = vi.fn();
    render(
      <ExportFilesChoice
        format="3mf"
        oneProject={false}
        contents={PIECES_ONLY}
        onChange={onChange}
      />
    );
    expect(pieces()).toBeChecked();
    expect(screen.getByText('You get a ZIP with a print guide.')).toBeInTheDocument();

    pieces().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(['stl', 'step'] as const)('says how to get one file while the format is %s', (format) => {
    render(
      <ExportFilesChoice format={format} oneProject contents={PIECES_ONLY} onChange={vi.fn()} />
    );
    expect(allInOne()).toBeDisabled();
    expect(pieces()).toBeChecked();
    expect(
      screen.getByText('You get a ZIP with a print guide. Pick 3MF for one file with everything.')
    ).toBeInTheDocument();
  });
});
