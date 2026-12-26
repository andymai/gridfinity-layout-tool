import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AskAiAttachedPhoto } from './AskAiAttachedPhoto';

const photo = { data: '/9j/AAAA', width: 640, height: 480 };
const lengthField = () => screen.queryByRole('textbox', { name: /^Length of the longest tool/ });

describe('AskAiAttachedPhoto', () => {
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
  });
});
