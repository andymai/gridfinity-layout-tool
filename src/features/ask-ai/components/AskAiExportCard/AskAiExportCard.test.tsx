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

  it('says so when this browser could not prepare the export', () => {
    render(<AskAiExportCard call={card(null)} />);
    expect(screen.getByText('This browser could not prepare the export.')).toBeInTheDocument();
  });
});
