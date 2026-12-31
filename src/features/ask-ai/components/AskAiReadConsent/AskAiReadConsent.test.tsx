import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiReadConsent } from '@/features/ask-ai/components/AskAiReadConsent';

describe('AskAiReadConsent', () => {
  it('gives the answer of each button, and takes none while it is disabled', () => {
    const onAllow = vi.fn();
    const onNotNow = vi.fn();
    const card = (disabled: boolean) => (
      <AskAiReadConsent
        request="Add a finger scoop to this bin."
        disabled={disabled}
        onAllow={onAllow}
        onNotNow={onNotNow}
      />
    );
    const { rerender } = render(card(true));
    expect(
      screen.getByRole('group', { name: 'Ask AI wants to read your saved data' })
    ).toHaveTextContent(/^Your data/);
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
    rerender(card(false));
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Always allow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onAllow.mock.calls).toEqual([['chat'], ['always']]);
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});
