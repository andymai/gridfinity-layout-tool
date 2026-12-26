import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { BinDesignsCallData } from '../../utils/binDesignCalls';
import { AskAiBinDesigns } from './AskAiBinDesigns';

const card = (data: Partial<BinDesignsCallData>): PreparedCall => ({
  id: 'toolu_b',
  kind: 'change',
  title: 'Create the missing designs',
  preview: null,
  data: { tool: 'binDesigns', input: {}, layoutId: 'desk', designs: [], left: 0, ...data },
  unavailable: false,
});

describe('AskAiBinDesigns', () => {
  it('lists each new design with the bins that get it, and what Undo leaves', () => {
    render(
      <AskAiBinDesigns
        call={card({
          designs: [
            { width: 2, depth: 3, height: 6, bins: 3 },
            { width: 1.5, depth: 1, height: 6, bins: 1 },
          ],
        })}
      />
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['2×3×63 bins', '1.5×1×61 bin']);
    expect(screen.getByText('Bins of the same size share one plain design.')).toBeInTheDocument();
    expect(screen.getByText(/designs stay in your library/)).toBeInTheDocument();
    expect(screen.queryByText(/still has no design|still have no design/)).toBeNull();
  });

  it('counts the bins that get none', () => {
    render(
      <AskAiBinDesigns
        call={card({ designs: [{ width: 1, depth: 1, height: 3, bins: 1 }], left: 2 })}
      />
    );
    expect(screen.getByText(/^2 bins still have no design/)).toBeInTheDocument();
  });

  it('shows nothing for a card with no plan', () => {
    const { container } = render(<AskAiBinDesigns call={{ ...card({}), data: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
