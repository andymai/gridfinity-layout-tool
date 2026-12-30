import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { resetAllStores } from '@/test/testUtils';
import { AskAiAttachedPhoto } from './AskAiAttachedPhoto';

const photo = { data: '/9j/AAAA', width: 640, height: 480 };
const lengthField = () => screen.queryByRole('textbox', { name: /^Length of the longest tool/ });

describe('AskAiAttachedPhoto', () => {
  beforeEach(() => resetAllStores());

  it('says how a photo gets its scale by itself, on the field and in sight', () => {
    render(<AskAiAttachedPhoto photo={photo} length="" onLength={vi.fn()} />);
    expect(screen.getByText(/Lay the tools on paper or beside a bank card/)).toBeVisible();
    expect(lengthField()).toHaveAccessibleDescription(/tools on paper/);
  });

  it.each([
    ['mm', 'Length of the longest tool (mm)', '1200', /from 1 to 1000 mm/],
    ['cm', 'Length of the longest tool (cm)', '120', /from 0.1 to 100 cm/],
    ['in', 'Length of the longest tool (in)', '152', /from 0.04 to 39.37 in/],
  ] as const)('takes the length in the unit of the reader: %s', (unit, label, tooLong, problem) => {
    setMeasureUnit(unit);
    render(<AskAiAttachedPhoto photo={photo} length={tooLong} onLength={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: label });
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(problem);
  });

  it('shows the photo with its size, and takes the length of the longest tool', () => {
    const onLength = vi.fn();
    render(<AskAiAttachedPhoto photo={photo} length="" onLength={onLength} />);
    expect(screen.getByRole('img', { name: 'Your photo' })).toBeInTheDocument();
    expect(screen.getByText('Photo, 640 × 480 px')).toBeInTheDocument();
    expect(lengthField()).toHaveAttribute('placeholder', 'Optional');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '152,4' } });
    expect(onLength).toHaveBeenCalledWith('152,4');
  });

  it('marks a length that no tool has, and not an empty field', () => {
    const { rerender } = render(<AskAiAttachedPhoto photo={photo} length="" onLength={vi.fn()} />);
    expect(lengthField()).not.toHaveAttribute('aria-invalid', 'true');
    rerender(<AskAiAttachedPhoto photo={photo} length="long" onLength={vi.fn()} />);
    expect(lengthField()).toHaveAttribute('aria-invalid', 'true');
    expect(lengthField()).toHaveAccessibleDescription(/from 1 to 1000/);
    rerender(<AskAiAttachedPhoto photo={photo} length="152,4" onLength={vi.fn()} />);
    expect(lengthField()).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/from 1 to 1000/)).toBeNull();
  });

  it('asks for no length while a photo is made ready, or where the host takes none', () => {
    const { rerender } = render(<AskAiAttachedPhoto photo={null} length="" onLength={vi.fn()} />);
    expect(screen.getByText('Making the photo ready…')).toBeInTheDocument();
    expect(lengthField()).toBeNull();
    rerender(<AskAiAttachedPhoto photo={photo} length="" />);
    expect(lengthField()).toBeNull();
    expect(screen.queryByText(/tools on paper/)).toBeNull();
  });
});
