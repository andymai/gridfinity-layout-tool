import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToolLengthField } from './ToolLengthField';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const field = () => screen.getByLabelText('scan.review.lengthLabel');
const set = () => screen.getByRole('button', { name: 'scan.review.lengthApply' });

describe('ToolLengthField', () => {
  it('starts from the tool’s length now, ready to type over', () => {
    render(<ToolLengthField index={2} currentMm={140.46} onSet={vi.fn()} onCancel={vi.fn()} />);
    expect(field()).toHaveValue('140.5');
    expect(field()).toHaveFocus();
  });

  it('takes a decimal comma, on the button or on Enter', () => {
    const onSet = vi.fn();
    render(<ToolLengthField index={1} currentMm={null} onSet={onSet} onCancel={vi.fn()} />);
    fireEvent.change(field(), { target: { value: '152,4' } });
    fireEvent.click(set());
    expect(onSet).toHaveBeenLastCalledWith(152.4);
    fireEvent.change(field(), { target: { value: '150' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onSet).toHaveBeenLastCalledWith(150);
  });

  it('says why a length is refused, where a screen reader finds it', () => {
    render(<ToolLengthField index={1} currentMm={null} onSet={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByText('scan.review.lengthInvalid')).toBeNull();
    fireEvent.change(field(), { target: { value: '0' } });
    const message = screen.getByText('scan.review.lengthInvalid');
    expect(field().getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
  });

  it.each(['', 'abc', '0', '-20'])('holds back a length of %j', (text) => {
    const onSet = vi.fn();
    render(<ToolLengthField index={1} currentMm={null} onSet={onSet} onCancel={vi.fn()} />);
    fireEvent.change(field(), { target: { value: text } });
    expect(set()).toBeDisabled();
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onSet).not.toHaveBeenCalled();
  });

  it('closes on Cancel', () => {
    const onCancel = vi.fn();
    render(<ToolLengthField index={1} currentMm={null} onSet={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
