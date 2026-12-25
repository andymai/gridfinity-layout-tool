import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { PartAsk } from '@/shared/components/preview/parts/PartAsk';

const onSend = vi.fn();
const onClose = vi.fn();
const field = () => screen.getByRole('textbox', { name: 'Your question' });

beforeEach(() => {
  vi.clearAllMocks();
  useAskAiEntry.setState({ begun: 'Wider ' });
  render(<PartAsk maxLength={900} onSend={onSend} onClose={onClose} />);
});

it('starts in the field with the words that were begun, and hands them over one time', () => {
  expect(field()).toHaveFocus();
  expect(field()).toHaveValue('Wider ');
  fireEvent.keyDown(field(), { key: 'Enter' });
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(onSend.mock.calls).toEqual([['Wider']]);
  expect(field()).toHaveValue('');
});

it('keeps the words when it closes', () => {
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledOnce();
  expect(onSend).not.toHaveBeenCalled();
  expect(useAskAiEntry.getState().begun).toBe('Wider ');
});
