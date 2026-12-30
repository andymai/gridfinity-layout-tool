import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { PlannedDelete } from '@/agent/reader/deleteItems';
import { AskAiDeleteItems } from './AskAiDeleteItems';

const card = (deletes: readonly PlannedDelete[] | null): PreparedCall => ({
  id: 'toolu_d',
  kind: 'change',
  title: 'Delete 2 items',
  preview: null,
  data: { tool: 'delete', input: {}, deletes },
  unavailable: false,
});

describe('AskAiDeleteItems', () => {
  it('lists the name, kind, size and last change of each item, and when Undo ends', () => {
    const modified = new Date(2026, 11, 5, 12).getTime();
    render(
      <AskAiDeleteItems
        call={card([
          { kind: 'layout', id: 'a', name: 'Garage', size: '4×3×6', modified },
          { kind: 'design', id: 'b', name: 'Vice', size: null, modified: Number.NaN },
        ])}
      />
    );
    const [layout, design] = screen.getAllByRole('listitem');
    expect(layout).toHaveTextContent('GarageLayout · 4×3×6 · Changed Dec 5, 2026');
    expect(design).toHaveTextContent(/^ViceBin design$/);
    expect(screen.getByText(/Undo ends when you close or reload the app/)).toBeInTheDocument();
  });

  it('gives no last change for a found layout', () => {
    render(
      <AskAiDeleteItems
        call={card([{ kind: 'layout', id: 'a', name: 'Garage', size: '4×3×6', modified: 1 }])}
      />
    );
    expect(screen.getByRole('listitem')).toHaveTextContent(/^GarageLayout · 4×3×6$/);
  });

  it('shows nothing for a card with no plan', () => {
    const { container } = render(<AskAiDeleteItems call={card(null)} />);
    expect(container).toBeEmptyDOMElement();
  });
});
