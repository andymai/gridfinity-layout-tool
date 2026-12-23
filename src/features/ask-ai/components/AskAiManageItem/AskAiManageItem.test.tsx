import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { ManageCallData } from '../../utils/manageCalls';
import { AskAiManageItem } from './AskAiManageItem';

const card = (data: Partial<ManageCallData>): PreparedCall => ({
  id: 'toolu_m',
  kind: 'change',
  title: 'Copy',
  preview: null,
  data: {
    tool: 'items',
    input: {},
    plan: null,
    newName: null,
    shared: false,
    stashed: 0,
    closing: null,
    ...data,
  },
  unavailable: false,
});

describe('AskAiManageItem', () => {
  it('names the copy, and says that nothing open changes', () => {
    render(
      <AskAiManageItem
        call={card({
          plan: { action: 'duplicate', kind: 'design', id: 'v', from: 'Vice', name: null },
          newName: 'Copy of Vice',
        })}
      />
    );
    expect(screen.getByText('Bin design')).toBeInTheDocument();
    expect(screen.getByText('Name of the copy').nextElementSibling).toHaveTextContent(
      /^Copy of Vice$/
    );
    expect(screen.getByText(/What is open stays open/)).toBeInTheDocument();
  });

  it('names the layout of a baseplate, and the copy that a shared one makes', () => {
    const plan = {
      action: 'open',
      kind: 'baseplate',
      id: 'p',
      from: 'Thin',
      name: null,
      layout: { id: 'desk', name: 'Desk', baseplateId: null },
    } as const;
    const { rerender } = render(<AskAiManageItem call={card({ plan })} />);
    expect(screen.getByText('For the layout').nextElementSibling).toHaveTextContent('Desk');
    expect(screen.queryByText(/a copy of its own/)).toBeNull();
    rerender(<AskAiManageItem call={card({ plan, shared: true, stashed: 2 })} />);
    expect(screen.getByText(/a copy of its own/)).toBeInTheDocument();
    expect(screen.getByText('2 bins to the stash')).toBeInTheDocument();
  });

  it('shows nothing for a card with no plan', () => {
    const { container } = render(<AskAiManageItem call={card({})} />);
    expect(container).toBeEmptyDOMElement();
  });
});
