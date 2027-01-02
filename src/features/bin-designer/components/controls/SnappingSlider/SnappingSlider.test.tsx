import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SnappingSlider } from './SnappingSlider';
import type { SnappingSliderOption } from './SnappingSlider';

describe('SnappingSlider', () => {
  const options: SnappingSliderOption[] = [
    { value: 0.4, description: 'Fastest print' },
    { value: 0.8, description: 'Balanced' },
    { value: 1.2, description: 'Standard' },
    { value: 1.6, description: 'Durable' },
    { value: 2.0, description: 'Very sturdy' },
  ];

  const defaultProps = {
    label: 'Wall thickness',
    value: 1.2,
    onChange: vi.fn(),
    options,
  };

  it('renders label and current value', () => {
    render(<SnappingSlider {...defaultProps} />);
    expect(screen.getByText('Wall thickness')).toBeInTheDocument();
    expect(screen.getByText('1.2 mm')).toBeInTheDocument();
  });

  it('renders tick marks for each option', () => {
    render(<SnappingSlider {...defaultProps} />);
    // Each option has a button with aria-label (note: 2.0 renders as "2" in JS)
    expect(screen.getByLabelText('Select 0.4mm')).toBeInTheDocument();
    expect(screen.getByLabelText('Select 0.8mm')).toBeInTheDocument();
    expect(screen.getByLabelText('Select 1.2mm')).toBeInTheDocument();
    expect(screen.getByLabelText('Select 1.6mm')).toBeInTheDocument();
    expect(screen.getByLabelText('Select 2mm')).toBeInTheDocument();
  });

  it('labels a percentage scale, not just the selected stop', () => {
    const coverage: SnappingSliderOption[] = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100].map(
      (value) => ({ value, description: '' })
    );
    render(
      <SnappingSlider
        label="Rail coverage"
        value={50}
        onChange={vi.fn()}
        options={coverage}
        unit="%"
      />
    );
    for (const value of [50, 60, 70, 80, 90, 100]) {
      expect(screen.getByLabelText(`Select ${value}%`)).toBeInTheDocument();
    }
  });

  it('drops a labelled stop that would collide with its neighbour', () => {
    const crowded: SnappingSliderOption[] = [0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.6].map((value) => ({
      value,
      description: '',
    }));
    render(<SnappingSlider {...defaultProps} options={crowded} value={1.2} />);
    // 2.4 sits one ninth of the track from 2.6, too close for both labels.
    expect(screen.getByLabelText('Select 2.6mm')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select 2.4mm')).not.toBeInTheDocument();
  });

  it('always labels the selected stop', () => {
    const crowded: SnappingSliderOption[] = [0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.6].map((value) => ({
      value,
      description: '',
    }));
    render(<SnappingSlider {...defaultProps} options={crowded} value={2.4} />);
    expect(screen.getByLabelText('Select 2.4mm')).toBeInTheDocument();
  });

  it('keeps the end labels inside the slider while centring the rest on their stops', () => {
    render(<SnappingSlider {...defaultProps} />);
    const first = screen.getByLabelText('Select 0.4mm');
    const middle = screen.getByLabelText('Select 1.2mm');
    const last = screen.getByLabelText('Select 2mm');

    expect(first).toHaveClass('translate-x-[max(-50%,-12px)]');
    expect(last).toHaveClass('translate-x-[min(-50%,calc(12px_-_100%))]');
    expect(middle).toHaveClass('-translate-x-1/2');
    expect(first).not.toHaveClass('-translate-x-1/2');
    expect(last).not.toHaveClass('-translate-x-1/2');
  });

  it('insets the stops so the thumb stays inside the track', () => {
    render(<SnappingSlider {...defaultProps} value={2.0} />);
    expect(screen.getByTestId('slider-thumb').style.left).toBe('calc(100% - 12px)');
  });

  it('maps the pointer onto the inset stops', () => {
    const onChange = vi.fn();
    render(<SnappingSlider {...defaultProps} onChange={onChange} />);
    const track = screen.getByTestId('snapping-slider-track');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 100,
      width: 100,
      top: 0,
      bottom: 32,
      height: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // On a 100px track inset 12px each side, 0.8 sits at 31px and 1.2 at 50px.
    fireEvent.pointerDown(track, { clientX: 40, pointerId: 1 });
    fireEvent.pointerUp(track, { clientX: 40, pointerId: 1 });
    expect(onChange).toHaveBeenCalledWith(0.8);
  });

  it('shows description for current value', () => {
    render(<SnappingSlider {...defaultProps} value={1.2} />);
    expect(screen.getByText('Standard')).toBeInTheDocument();
  });

  it('updates description when value changes', () => {
    const { rerender } = render(<SnappingSlider {...defaultProps} value={0.4} />);
    expect(screen.getByText('Fastest print')).toBeInTheDocument();

    rerender(<SnappingSlider {...defaultProps} value={2.0} />);
    expect(screen.getByText('Very sturdy')).toBeInTheDocument();
  });

  it('calls onChange when tick is clicked', () => {
    const onChange = vi.fn();
    render(<SnappingSlider {...defaultProps} onChange={onChange} />);

    fireEvent.click(screen.getByLabelText('Select 0.8mm'));
    expect(onChange).toHaveBeenCalledWith(0.8);
  });

  it('calls onChange with snapped value on pointer release', () => {
    const onChange = vi.fn();
    const { container } = render(<SnappingSlider {...defaultProps} onChange={onChange} />);

    const slider = container.querySelector('[data-testid="snapping-slider-track"]') as HTMLElement;

    // Mock getBoundingClientRect for position calculation
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 100,
      width: 100,
      top: 0,
      bottom: 32,
      height: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Simulate pointer drag to ~25% (should snap to 0.8)
    fireEvent.pointerDown(slider, { clientX: 25, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled(); // Not called during drag
    fireEvent.pointerUp(slider, { clientX: 25, pointerId: 1 });
    expect(onChange).toHaveBeenCalledWith(0.8); // Snapped to nearest
  });

  it('puts stops at equal distances when their steps grow', () => {
    const onChange = vi.fn();
    const growing = [0.4, 0.8, 1.2, 2, 8].map((value) => ({ value, description: '' }));
    const { container } = render(
      <SnappingSlider {...defaultProps} options={growing} onChange={onChange} evenStops />
    );
    const slider = container.querySelector('[data-testid="snapping-slider-track"]') as HTMLElement;
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 424, 32));
    const stopAt = (clientX: number): unknown => {
      fireEvent.pointerDown(slider, { clientX, pointerId: 1 });
      fireEvent.pointerUp(slider, { clientX, pointerId: 1 });
      return onChange.mock.lastCall?.[0];
    };
    expect([12, 112, 212, 312, 412].map(stopAt)).toEqual([0.4, 0.8, 1.2, 2, 8]);
  });

  it('applies disabled styling', () => {
    const { container } = render(<SnappingSlider {...defaultProps} disabled />);
    expect(container.querySelector('.opacity-50')).not.toBeNull();
  });

  it('does not call onChange when disabled and tick is clicked', () => {
    const onChange = vi.fn();
    render(<SnappingSlider {...defaultProps} onChange={onChange} disabled />);

    const tick = screen.getByLabelText('Select 0.8mm');
    fireEvent.click(tick);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows custom unit suffix', () => {
    render(<SnappingSlider {...defaultProps} unit="px" />);
    expect(screen.getByText('1.2 px')).toBeInTheDocument();
  });

  it('shows default value marker when defaultValue is provided', () => {
    const { container } = render(<SnappingSlider {...defaultProps} defaultValue={1.2} />);
    // Default marker has title="Default"
    const marker = container.querySelector('[title="Default"]');
    expect(marker).not.toBeNull();
  });

  it('highlights active tick mark', () => {
    render(<SnappingSlider {...defaultProps} value={0.8} />);
    // Active tick text has text-accent class
    const activeLabel = screen.getByText('0.8');
    expect(activeLabel).toHaveClass('text-accent');
  });

  it('has aria-live region for description updates', () => {
    render(<SnappingSlider {...defaultProps} />);
    const description = screen.getByText('Standard');
    expect(description).toHaveAttribute('aria-live', 'polite');
  });

  describe('keyboard navigation', () => {
    it('increments value with ArrowRight', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={1.2} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowRight' });

      expect(onChange).toHaveBeenCalledWith(1.6);
    });

    it.each([
      ['ArrowRight', 1.6],
      ['ArrowLeft', 1.2],
    ])('goes from a value between two stops to the next one with %s', (key, expected) => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={1.3} onChange={onChange} />);

      fireEvent.keyDown(screen.getByRole('slider'), { key });

      expect(onChange).toHaveBeenCalledExactlyOnceWith(expected);
    });

    it('decrements value with ArrowLeft', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={1.2} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowLeft' });

      expect(onChange).toHaveBeenCalledWith(0.8);
    });

    it('increments value with ArrowUp', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={0.8} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowUp' });

      expect(onChange).toHaveBeenCalledWith(1.2);
    });

    it('decrements value with ArrowDown', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={0.8} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowDown' });

      expect(onChange).toHaveBeenCalledWith(0.4);
    });

    it('jumps to first value with Home', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={1.6} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'Home' });

      expect(onChange).toHaveBeenCalledWith(0.4);
    });

    it('jumps to last value with End', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={0.8} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'End' });

      expect(onChange).toHaveBeenCalledWith(2.0);
    });

    it('does not change value when at min and pressing ArrowLeft', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={0.4} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowLeft' });

      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not change value when at max and pressing ArrowRight', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={2.0} onChange={onChange} />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowRight' });

      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not respond to keyboard when disabled', () => {
      const onChange = vi.fn();
      render(<SnappingSlider {...defaultProps} value={1.2} onChange={onChange} disabled />);

      const input = document.querySelector('input[type="range"]') as HTMLElement;
      fireEvent.keyDown(input, { key: 'ArrowRight' });

      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('snap behavior', () => {
    it('snaps to nearest value on pointer release', () => {
      const onChange = vi.fn();
      const { container } = render(<SnappingSlider {...defaultProps} onChange={onChange} />);

      const slider = container.querySelector(
        '[data-testid="snapping-slider-track"]'
      ) as HTMLElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        right: 100,
        width: 100,
        top: 0,
        bottom: 32,
        height: 32,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      // Drag to ~5% of track (close to 0.4), release
      fireEvent.pointerDown(slider, { clientX: 5, pointerId: 1 });
      fireEvent.pointerUp(slider, { clientX: 5, pointerId: 1 });
      expect(onChange).toHaveBeenCalledWith(0.4);
    });

    it('snaps to nearest from middle positions', () => {
      const onChange = vi.fn();
      const { container } = render(<SnappingSlider {...defaultProps} onChange={onChange} />);

      const slider = container.querySelector(
        '[data-testid="snapping-slider-track"]'
      ) as HTMLElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        right: 100,
        width: 100,
        top: 0,
        bottom: 32,
        height: 32,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      // Drag to ~30% of track (between 0.8 and 1.2, closer to 0.8)
      fireEvent.pointerDown(slider, { clientX: 30, pointerId: 1 });
      fireEvent.pointerUp(slider, { clientX: 30, pointerId: 1 });
      expect(onChange).toHaveBeenCalledWith(0.8);
    });
  });
});

describe('SnappingSlider keyboard focus', () => {
  it('puts the range input, as the peer, directly before the knob that shows its focus', () => {
    render(
      <SnappingSlider
        label="Wall thickness"
        value={1.2}
        onChange={() => {}}
        options={[
          { value: 0.8, description: 'Balanced' },
          { value: 1.2, description: 'Standard' },
        ]}
      />
    );
    const input = screen.getByRole('slider');
    const thumb = screen.getByTestId('slider-thumb');

    expect(input).toHaveClass('peer');
    expect(thumb.previousElementSibling).toBe(input);
  });
});
