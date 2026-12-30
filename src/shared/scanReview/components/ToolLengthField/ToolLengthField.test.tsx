import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { speakEnglishInThisTest } from '@/test/mocks/i18nEcho';
import { resetAllStores } from '@/test/testUtils';
import { ToolLengthField } from './ToolLengthField';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const field = () => screen.getByLabelText('scan.review.lengthLabel');
const set = () => screen.getByRole('button', { name: 'scan.review.lengthApply' });

describe('ToolLengthField', () => {
  beforeEach(() => resetAllStores());

  it.each([
    ['in', '6.5'],
    ['cm', '16.51'],
    ['mm', '165.1'],
  ] as const)('takes the length in the unit of the app and gives mm (%s)', (unit, typed) => {
    speakEnglishInThisTest();
    setMeasureUnit(unit);
    const onSet = vi.fn<(mm: number) => void>();
    render(<ToolLengthField index={1} currentMm={null} onSet={onSet} />);
    const labelled = screen.getByLabelText(`Length of tool 1 (${unit})`);
    fireEvent.change(labelled, { target: { value: typed } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(onSet.mock.lastCall?.[0]).toBeCloseTo(165.1, 9);
  });

  it('gives back the exact length when nothing was typed', () => {
    setMeasureUnit('in');
    const onSet = vi.fn();
    render(<ToolLengthField index={1} currentMm={140.4637} onSet={onSet} />);
    expect(field()).toHaveValue('5.53');
    fireEvent.click(set());
    expect(onSet).toHaveBeenLastCalledWith(140.4637);
  });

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
