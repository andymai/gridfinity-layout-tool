import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiComposer } from './AskAiComposer';

const props = {
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  onStop: vi.fn(),
  working: false,
  placeholder: 'Ask about this layout',
};

describe('AskAiComposer', () => {
  it('keeps Send in the field, off until there is a question, and sends on Enter', () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<AskAiComposer {...props} value="" onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    rerender(<AskAiComposer {...props} value="Where is room?" onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your question' }), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.getByText(/Answers can be wrong/)).toBeInTheDocument();
  });

  it('shows Stop in place of Send while an answer streams', () => {
    const onStop = vi.fn();
    render(<AskAiComposer {...props} value="x" working onStop={onStop} />);
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('shows how full the chat is as a progress bar, and explains it with Compact now on click', () => {
    const onCompact = vi.fn();
    const { rerender } = render(
      <AskAiComposer {...props} value="" fill={0.42} onCompact={onCompact} />
    );
    const meter = screen.getByRole('progressbar', { name: 'Chat size' });
    expect(meter).toHaveAttribute('aria-valuenow', '42');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chat 42% full' }));
    expect(screen.getByRole('dialog', { name: 'Chat size' })).toHaveTextContent(
      /reads the whole chat again/
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compact now' }));
    expect(onCompact).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<AskAiComposer {...props} value="" fill={0.86} onCompact={onCompact} />);
    expect(screen.getByRole('button', { name: 'Chat 86% full' }).parentElement).toHaveClass(
      'text-warning'
    );
  });

  it('shows no meter before the first answer', () => {
    render(<AskAiComposer {...props} value="" />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('offers the commands after a slash, and picks one with the keys', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const commands = [
      { name: 'new', description: 'Start a new chat' },
      { name: 'plan', args: '<W>x<D>', description: 'Plan a drawer' },
    ];
    const { rerender } = render(
      <AskAiComposer
        {...props}
        value="/"
        onChange={onChange}
        onSubmit={onSubmit}
        commands={commands}
      />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(field).toHaveAttribute('aria-activedescendant', options[0].id);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('/new');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(onChange).toHaveBeenLastCalledWith('/plan ');
    rerender(
      <AskAiComposer
        {...props}
        value="/p"
        onChange={onChange}
        onSubmit={onSubmit}
        commands={commands}
      />
    );
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('says why a command did not run', () => {
    render(<AskAiComposer {...props} value="/x" error="There is no /x command here." />);
    expect(screen.getByRole('alert')).toHaveTextContent('There is no /x command here.');
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveAccessibleDescription(
      'There is no /x command here.'
    );
  });

  it('opens the commands from a button on a phone, which has no keys for them', () => {
    const onChange = vi.fn();
    render(<AskAiComposer {...props} value="" onChange={onChange} touch />);
    fireEvent.click(screen.getByRole('button', { name: 'Commands' }));
    expect(onChange).toHaveBeenCalledWith('/');
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
  });
});
