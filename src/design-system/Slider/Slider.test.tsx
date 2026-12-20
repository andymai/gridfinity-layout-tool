import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Slider } from './Slider';

describe('Slider', () => {
  const defaultProps = {
    value: 50,
    onChange: vi.fn(),
    min: 0,
    max: 100,
    'aria-label': 'Volume',
  };

  it('renders a slider role element', () => {
    render(<Slider {...defaultProps} />);
    expect(screen.getByRole('slider')).toBeDefined();
  });

  it('sets aria attributes from props', () => {
    render(<Slider {...defaultProps} />);
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    expect(slider).toHaveAttribute('aria-valuemin', '0');
    expect(slider).toHaveAttribute('aria-valuemax', '100');
    expect(slider).toHaveAttribute('aria-label', 'Volume');
  });

  it('supports keyboard ArrowRight to increment', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} step={1} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(51);
  });

  it('supports keyboard ArrowLeft to decrement', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} step={1} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith(49);
  });

  it('clamps keyboard increments to max', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} value={100} onChange={onChange} step={1} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clamps keyboard decrements to min', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} value={0} onChange={onChange} step={1} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('supports Home key to jump to min', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(onChange).toHaveBeenCalledWith(0);
  });

  it('supports End key to jump to max', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(onChange).toHaveBeenCalledWith(100);
  });

  it('does not respond to keyboard when disabled', () => {
    const onChange = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} disabled />);
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders filled track proportional to value', () => {
    const { container } = render(<Slider {...defaultProps} value={75} />);
    const filledTrack = container.querySelector('[data-testid="slider-fill"]');
    expect(filledTrack).not.toBeNull();
    expect(filledTrack?.getAttribute('style')).toContain('width: 75%');
  });

  it('renders thumb at correct position', () => {
    const { container } = render(<Slider {...defaultProps} value={75} />);
    const thumb = container.querySelector('[data-testid="slider-thumb"]');
    expect(thumb).not.toBeNull();
    expect(thumb?.getAttribute('style')).toContain('left: 75%');
  });

  it('applies disabled styles', () => {
    const { container } = render(<Slider {...defaultProps} disabled />);
    expect(container.firstChild).toHaveClass('opacity-50');
  });

  it('supports fractional step values', () => {
    const onChange = vi.fn();
    render(
      <Slider {...defaultProps} value={5.0} min={0} max={10} step={0.5} onChange={onChange} />
    );
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(5.5);
  });

  it('commits a native change, such as Page Up or a screen reader step, as a whole step', () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<Slider {...defaultProps} onChange={onChange} onCommit={onCommit} />);

    fireEvent.change(screen.getByRole('slider'), { target: { value: '60' } });

    expect(onChange).toHaveBeenCalledWith(60);
    expect(onCommit).toHaveBeenCalledWith(60);
  });

  it('waits for the release to commit a native change during a pointer drag', () => {
    const onCommit = vi.fn();
    const { container } = render(<Slider {...defaultProps} onCommit={onCommit} />);
    const track = container.querySelector('.touch-none');
    if (!(track instanceof HTMLElement)) throw new Error('no track');
    track.setPointerCapture = vi.fn();
    track.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(track, { pointerId: 1, clientX: 0 });
    fireEvent.change(screen.getByRole('slider'), { target: { value: '60' } });
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerUp(track, { pointerId: 1, clientX: 0 });
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it('accepts aria-describedby for external descriptions', () => {
    render(<Slider {...defaultProps} aria-describedby="help-text" />);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-describedby', 'help-text');
  });
});

describe('Slider keyboard focus', () => {
  it('puts the range input, as the peer, before the knob that shows its focus', () => {
    render(<Slider value={50} onChange={() => {}} min={0} max={100} aria-label="Volume" />);
    const input = screen.getByRole('slider', { name: 'Volume' });
    const thumb = screen.getByTestId('slider-thumb');

    expect(input).toHaveClass('peer');
    expect(input.compareDocumentPosition(thumb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(thumb.parentElement).toBe(input.parentElement);
  });
});
