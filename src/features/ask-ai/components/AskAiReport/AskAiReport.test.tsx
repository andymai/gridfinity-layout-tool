import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { AskAiReport } from './AskAiReport';

const card = (data: unknown): PreparedCall => ({
  id: 'toolu_r',
  kind: 'change',
  title: 'Tell the developers about a problem',
  preview: null,
  data,
  unavailable: false,
});

describe('AskAiReport', () => {
  it('shows the exact text, and who reads it', () => {
    const text = 'The export has no bins.\nI linked none of them.';
    render(<AskAiReport call={card({ tool: 'report', kind: 'problem', text })} />);
    expect(screen.getByText(/The export has no bins/).textContent).toBe(text);
    expect(screen.getByText(/It is not public/)).toBeInTheDocument();
  });

  it('takes the focus, so that the keyboard can scroll a long text', () => {
    const text = 'It froze. '.repeat(90).trim();
    render(<AskAiReport call={card({ tool: 'report', kind: 'problem', text })} />);
    const area = screen.getByRole('region', { name: 'Report' });
    expect(area).toHaveTextContent(text);
    area.focus();
    expect(area).toHaveFocus();
  });

  it('shows the text as text, never as markup', () => {
    const text = '<img src=x onerror=alert(1)> [link](https://example.com)';
    const { container } = render(
      <AskAiReport call={card({ tool: 'report', kind: 'request', text })} />
    );
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(container.querySelector('img, a')).toBeNull();
  });

  it('shows nothing for another card', () => {
    const { container } = render(<AskAiReport call={card({ tool: 'binDesigns' })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
