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

  it('fits the starters to how the tool stands', () => {
    const names = (): (string | null)[] =>
      screen.getAllByRole('button').map((button) => button.textContent);
    const { rerender } = render(<AskAiEmpty mode="layout" situation="empty" onStart={vi.fn()} />);
    expect(names()).toEqual([
      'Fill this drawer with bins for pens, screws and tape.',
      'How do I set the size of my print bed?',
      'My drawer is not a whole number of grid units. What do I do?',
    ]);
    rerender(<AskAiEmpty mode="layout" situation="stash" onStart={vi.fn()} />);
    expect(names()).toEqual([
      'Find room on the grid for the bins in my stash.',
      'Where is there room for another 2 × 2 bin?',
      'Check this layout for problems.',
    ]);
    rerender(<AskAiEmpty mode="designer" situation="pockets" onStart={vi.fn()} />);
    expect(names()).toEqual([
      'Pack the pockets into the smallest bin.',
      'How do I trace a tool from a photo?',
      'Check this bin for print problems.',
    ]);
    rerender(<AskAiEmpty mode="designer" situation="failed" onStart={vi.fn()} />);
    expect(names()[0]).toBe('My bin fails to build. What do I change to fix it?');
    rerender(<AskAiEmpty mode="baseplate" situation="split" onStart={vi.fn()} />);
    expect(names()).toEqual([
      'How do I lock the pieces of my baseplate together?',
      'Should my baseplate have magnet holes?',
      'Check this baseplate for problems.',
    ]);
    rerender(<AskAiEmpty mode="baseplate" situation="failed" onStart={vi.fn()} />);
    expect(names()[0]).toBe('My baseplate fails to build. What do I change to fix it?');
    // A situation of another tool gets the tool's usual set.
    rerender(<AskAiEmpty mode="baseplate" situation="pockets" onStart={vi.fn()} />);
    expect(names()[0]).toBe('How do I split a baseplate for my print bed?');
  });

  it("runs the tool's checks from a check starter, and only where the tool has checks", () => {
    const onStart = vi.fn();
    const { rerender } = render(<AskAiEmpty mode="layout" onStart={onStart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check this layout for problems.' }));
    rerender(<AskAiEmpty mode="designer" situation="pockets" onStart={onStart} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pack the pockets into the smallest bin.' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check this bin for print problems.' }));
    rerender(<AskAiEmpty mode="baseplate" onStart={onStart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Does this baseplate fit my print bed?' }));
    expect(onStart.mock.calls.map(([sent]) => sent as string)).toEqual([
      '/check',
      '/arrange Pack the pockets into the smallest bin.',
      '/check',
      '/check',
    ]);
    onStart.mockClear();
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      rerender(<AskAiEmpty mode={mode} situation="other" onStart={onStart} />);
      for (const button of screen.getAllByRole('button')) fireEvent.click(button);
    }
    const sent = onStart.mock.calls.map(([text]) => text as string);
    expect(sent).toHaveLength(9);
    expect(
      sent.filter((text) => text.startsWith('/') || /check|fit my print bed/i.test(text))
    ).toEqual([]);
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
