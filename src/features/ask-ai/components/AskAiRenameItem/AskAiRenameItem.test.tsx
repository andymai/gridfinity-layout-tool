import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { RenameCallData } from '../../utils/renameCalls';
import { AskAiRenameItem } from './AskAiRenameItem';

const card = (rename: RenameCallData['rename']): PreparedCall => ({
  id: 'toolu_r',
  kind: 'change',
  title: 'Rename to Vice Grips 5',
  preview: null,
  data: { tool: 'rename', input: {}, rename } satisfies RenameCallData,
  unavailable: false,
});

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
});
