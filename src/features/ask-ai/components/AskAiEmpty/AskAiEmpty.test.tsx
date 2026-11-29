import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiEmpty } from './AskAiEmpty';

beforeEach(() => {
  localStorage.clear();
  useAskAiPrefs.setState({ readsAlways: false, readsChat: false });
});

describe('AskAiEmpty', () => {
  it('says what Ask AI does here, and asks a starter question', () => {
    const onStart = vi.fn();
    render(<AskAiEmpty mode="layout" onStart={onStart} />);
    expect(screen.getByRole('heading', { name: 'Ask about this layout' })).toBeInTheDocument();
    expect(screen.getByText('Try')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(3);
    fireEvent.click(
      screen.getByRole('button', { name: 'Where is there room for another 2 × 2 bin?' })
    );
    expect(onStart).toHaveBeenCalledWith('Where is there room for another 2 × 2 bin?');
  });

  it('fits the heading and the starters to the tool on screen', () => {
    const { rerender } = render(<AskAiEmpty mode="designer" onStart={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Ask about this bin' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'How tall can a bin be on my printer?' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Check this bin for print problems.' })
    ).toBeInTheDocument();
    rerender(<AskAiEmpty mode="baseplate" onStart={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Ask about this baseplate' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Does this baseplate fit my print bed?' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it('says that it reads only what the reader allows, and asks first again on request', () => {
    const { rerender } = render(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    expect(
      screen.getByText('Ask AI reads your layouts, designs and settings only after you allow it.')
    ).toBeInTheDocument();
    useAskAiPrefs.getState().allowReadsAlways();
    rerender(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    expect(
      screen.getByText('Ask AI reads your layouts, designs and settings without asking.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask first' }));
    expect(useAskAiPrefs.getState().readsAlways).toBe(false);
    expect(screen.getByText(/only after you allow it/)).toBeInTheDocument();
  });

  it("follows Always allow and Ask first from another tab, and keeps this chat's choice", () => {
    useAskAiPrefs.getState().allowReadsForChat();
    render(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    act(() => {
      localStorage.setItem('gridfinity:ask-ai-reads-always', '1');
      window.dispatchEvent(new StorageEvent('storage', { key: 'gridfinity:ask-ai-reads-always' }));
    });
    expect(screen.getByRole('button', { name: 'Ask first' })).toBeInTheDocument();
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(screen.queryByRole('button', { name: 'Ask first' })).not.toBeInTheDocument();
    expect(useAskAiPrefs.getState().readsChat).toBe(true);
  });

  it('takes no starter while Ask AI rests', () => {
    render(<AskAiEmpty mode="layout" onStart={vi.fn()} disabled />);
    for (const starter of screen.getAllByRole('button')) expect(starter).toBeDisabled();
  });
});
