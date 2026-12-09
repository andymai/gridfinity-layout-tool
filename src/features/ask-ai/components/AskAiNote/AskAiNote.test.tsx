import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AskAiNote } from './AskAiNote';

describe('AskAiNote', () => {
  it('shows its text beside an icon that assistive tech skips, under the id of its caller', () => {
    render(<AskAiNote id="note">Nothing changes yet.</AskAiNote>);
    const note = screen.getByText('Nothing changes yet.');
    expect(note).toHaveAttribute('id', 'note');
    expect(note.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
