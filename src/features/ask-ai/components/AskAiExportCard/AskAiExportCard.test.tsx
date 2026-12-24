import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { ExportCallData } from '../../utils/exportCalls';
import { AskAiExportCard } from './AskAiExportCard';

const card = (planned: ExportCallData['export']): PreparedCall => ({
  id: 'toolu_e',
  kind: 'change',
  title: 'Export Screw bin',
  preview: null,
  data: {
    tool: 'export',
    input: {},
    designId: 'screws',
    session: 1,
    export: planned,
  } satisfies ExportCallData,
  unavailable: planned === null,
});

describe('AskAiExportCard', () => {
  it('shows the format and the pieces of a print file', () => {
    render(
      <AskAiExportCard
        call={card({ kind: 'design', name: 'Screw bin', format: '3mf', split: true })}
      />
    );
    expect(screen.getByText('Format').nextElementSibling).toHaveTextContent(/^3MF$/);
    expect(screen.getByText('Pieces').nextElementSibling).toHaveTextContent(
      'Split to fit the print bed'
    );
    expect(screen.getByText(/Nothing downloads until you press/)).toBeInTheDocument();
  });

  it('shows one piece for a bin that the window prints whole', () => {
    render(
      <AskAiExportCard
        call={card({ kind: 'design', name: 'Screw bin', format: 'stl', split: null })}
      />
    );
    expect(screen.getByText('Pieces').nextElementSibling).toHaveTextContent(/^One piece$/);
  });

  it('counts the label plates, and names no pieces for them', () => {
    render(
      <AskAiExportCard
        call={card({
          kind: 'labelPlates',
          name: 'Screw bin',
          format: 'stl',
          split: null,
          plates: 4,
        })}
      />
    );
    expect(screen.getByText('Label plates').nextElementSibling).toHaveTextContent(/^4$/);
    expect(screen.queryByText('Pieces')).not.toBeInTheDocument();
  });

  it('counts the bins of a layout ZIP, and the bins that it leaves out', () => {
    const layout = { kind: 'layout', name: 'Kitchen', format: 'stl', split: null } as const;
    const { unmount } = render(<AskAiExportCard call={card({ ...layout, bins: 5, skipped: 2 })} />);
    expect(screen.getByText('Bins with a design').nextElementSibling).toHaveTextContent(/^5$/);
    expect(screen.getByText('Bins without a design').nextElementSibling).toHaveTextContent(/^2$/);
    expect(screen.queryByText('Pieces')).not.toBeInTheDocument();
    unmount();
    render(<AskAiExportCard call={card({ ...layout, bins: 5, skipped: 0 })} />);
    expect(screen.queryByText('Bins without a design')).not.toBeInTheDocument();
  });

  it('shows how a baseplate prints: stacked, in pieces or whole', () => {
    const plate = { kind: 'baseplate', name: 'Kitchen', format: '3mf' } as const;
    const pieces = (): HTMLElement | null =>
      screen.getByText('Pieces').nextElementSibling as HTMLElement;
    const { rerender } = render(
      <AskAiExportCard call={card({ ...plate, split: null, stacked: true })} />
    );
    expect(pieces()).toHaveTextContent(/^Stacked, one file for each tower$/);
    rerender(<AskAiExportCard call={card({ ...plate, split: true })} />);
    expect(pieces()).toHaveTextContent('Split to fit the print bed');
    rerender(<AskAiExportCard call={card({ ...plate, split: null })} />);
    expect(pieces()).toHaveTextContent(/^One piece$/);
  });

  it('says so when this browser could not prepare the export', () => {
    render(<AskAiExportCard call={card(null)} />);
    expect(screen.getByText('This browser could not prepare the export.')).toBeInTheDocument();
  });

  it('shows the ranges and the bins of a design at several sizes', () => {
    const range = { from: 1, to: 3, step: 1 };
    render(
      <AskAiExportCard
        call={card({
          kind: 'design',
          name: 'Screw bin',
          format: '3mf',
          split: null,
          sizes: {
            width: range,
            depth: range,
            height: { from: 4, to: 4, step: 1 },
            bins: 6,
            turned: 3,
            unbuildable: 2,
            cut: 0,
          },
        })}
      />
    );
    expect(screen.getByText('Width').nextElementSibling).toHaveTextContent(/^1 to 3, step 1$/);
    expect(screen.getByText('Height').nextElementSibling).toHaveTextContent(/^4$/);
    expect(screen.getByText('Bins').nextElementSibling).toHaveTextContent(/^6$/);
    expect(screen.getByText('2 sizes cannot be built from this design.')).toBeInTheDocument();
    expect(screen.queryByText('Pieces')).not.toBeInTheDocument();
  });

  it('counts the saved designs, and the ones that the window leaves out', () => {
    render(
      <AskAiExportCard
        call={card({
          kind: 'designs',
          name: '',
          format: 'stl',
          split: null,
          designs: 5,
          skipped: 1,
          designIds: ['a', 'b', 'c', 'd', 'e', 'f'],
        })}
      />
    );
    expect(screen.getByText('Saved designs').nextElementSibling).toHaveTextContent(/^5$/);
    expect(screen.getByText('Left out').nextElementSibling).toHaveTextContent(/^1$/);
  });
});
