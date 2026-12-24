import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { RenameCallData } from '../../utils/renameCalls';
import { AskAiRenameItem } from './AskAiRenameItem';

type Planned = NonNullable<RenameCallData['renames']>[number];

const cardOf = (renames: RenameCallData['renames']): PreparedCall => ({
  id: 'toolu_r',
  kind: 'change',
  title: 'Rename to Vice Grips 5',
  preview: null,
  data: { tool: 'rename', input: {}, renames } satisfies RenameCallData,
  unavailable: false,
});
const card = (rename: Planned | null): PreparedCall => cardOf(rename === null ? null : [rename]);

describe('AskAiRenameItem', () => {
  it('shows the kind of item, its old name and its new name', () => {
    render(
      <AskAiRenameItem
        call={card({ kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' })}
      />
    );
    expect(screen.getByText('Bin design')).toBeInTheDocument();
    expect(screen.getByText('Old name').nextElementSibling).toHaveTextContent(/^Vice Grips$/);
    expect(screen.getByText('New name').nextElementSibling).toHaveTextContent(/^Vice Grips 5$/);
  });

  it('names a layout as a layout', () => {
    render(
      <AskAiRenameItem
        call={card({ kind: 'layout', id: 'desk', from: 'Desk', to: 'Garage drawer' })}
      />
    );
    expect(screen.getByText('Layout')).toBeInTheDocument();
  });

  it('shows nothing for a card with no rename', () => {
    const { container } = render(<AskAiRenameItem call={card(null)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows several renames as rows, each with its kind and both names', () => {
    render(
      <AskAiRenameItem
        call={cardOf([
          { kind: 'design', id: 'a', from: 'Bin 1', to: 'Screws' },
          { kind: 'layout', id: 'desk', from: 'Desk', to: 'Garage drawer' },
        ])}
      />
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      'Bin designBin 1Screws',
      'LayoutDeskGarage drawer',
    ]);
    expect(screen.getByRole('columnheader', { name: 'Old name' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'New name' })).toBeInTheDocument();
  });
});
