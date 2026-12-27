import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditableDimensions } from './EditableDimensions';

describe('EditableDimensions', () => {
  const defaultProps = {
    widthMm: 441,
    depthMm: 357,
    minMm: 21,
    maxMm: 2300,
    onCommit: vi.fn(),
    'aria-label': 'Edit dimensions',
    widthLabel: 'Width mm',
    depthLabel: 'Depth mm',
  };

  it('renders as a button with formatted dimensions at rest', () => {
    render(<EditableDimensions {...defaultProps} />);
    const btn = screen.getByRole('button', { name: /^Edit dimensions/ });
    expect(btn).toHaveTextContent(/441\s*×\s*357\s*mm/);
  });

  it('shows persistent edit affordance classes on the button', () => {
    render(<EditableDimensions {...defaultProps} />);
    const btn = screen.getByRole('button', { name: /^Edit dimensions/ });
    expect(btn.className).toContain('underline');
    expect(btn.className).toContain('decoration-dotted');
    expect(btn.className).toContain('cursor-pointer');
  });

  it('mounts in edit mode, seeded with the current values, when asked to', () => {
    render(<EditableDimensions {...defaultProps} initialEditing />);

    expect(screen.getByLabelText('Width mm')).toHaveValue(441);
    expect(screen.getByLabelText('Depth mm')).toHaveValue(357);
  });

  it('reports edit mode opening and closing', () => {
    const onEditingChange = vi.fn();
    render(<EditableDimensions {...defaultProps} onEditingChange={onEditingChange} />);

    fireEvent.click(screen.getByRole('button', { name: /^Edit dimensions/ }));
    expect(onEditingChange).toHaveBeenLastCalledWith(true);

    fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Escape' });
    expect(onEditingChange).toHaveBeenLastCalledWith(false);
  });

  it('enters edit mode on click, showing two inputs', () => {
    render(<EditableDimensions {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: /^Edit dimensions/ }));

    const widthInput = screen.getByLabelText('Width mm');
    const depthInput = screen.getByLabelText('Depth mm');
    expect(widthInput).toBeInTheDocument();
    expect(depthInput).toBeInTheDocument();
    expect(widthInput).toHaveValue(441);
    expect(depthInput).toHaveValue(357);
  });

  it('commits values on Enter', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: '450' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    expect(onCommit).toHaveBeenCalledWith(450, 357);
  });

  it('commits values on blur outside container', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const depthInput = screen.getByLabelText('Depth mm');
    fireEvent.change(depthInput, { target: { value: '400' } });
    // Blur with relatedTarget outside the container
    fireEvent.blur(depthInput, { relatedTarget: document.body });

    expect(onCommit).toHaveBeenCalledWith(441, 400);
  });

  it('does not commit when tabbing between width and depth inputs', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    const depthInput = screen.getByLabelText('Depth mm');

    // Tab from width to depth — relatedTarget is the depth input (inside container)
    fireEvent.blur(widthInput, { relatedTarget: depthInput });

    expect(onCommit).not.toHaveBeenCalled();
  });

  it('cancels edit on Escape without committing', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: '999' } });
    fireEvent.keyDown(widthInput, { key: 'Escape' });

    expect(onCommit).not.toHaveBeenCalled();
    // Should return to button display
    expect(screen.getByRole('button', { name: /^Edit dimensions/ })).toBeInTheDocument();
  });

  it('clamps values to minimum', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: '5' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    expect(onCommit).toHaveBeenCalledWith(21, 357);
  });

  it('clamps values to maximum', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: '9999' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    expect(onCommit).toHaveBeenCalledWith(2300, 357);
  });

  it('does not commit on invalid (NaN) input', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: 'abc' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    expect(onCommit).not.toHaveBeenCalled();
  });

  it('shows fractional display values without trailing zeros', () => {
    render(<EditableDimensions {...defaultProps} widthMm={441.6} depthMm={357.2} />);
    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent(/441\.6\s*×\s*357\.2\s*mm/);
  });

  describe('with a height field', () => {
    const heightProps = {
      ...defaultProps,
      heightMm: 84,
      minHeightMm: 7,
      maxHeightMm: 350,
      heightLabel: 'Height mm',
    };

    it('renders all three dimensions at rest', () => {
      render(<EditableDimensions {...heightProps} />);
      const btn = screen.getByRole('button', { name: /^Edit dimensions/ });
      expect(btn).toHaveTextContent(/441\s*×\s*357\s*×\s*84\s*mm/);
    });

    it('commits all three values, clamping height to its own bounds', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...heightProps} onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));

      const heightInput = screen.getByLabelText('Height mm');
      expect(heightInput).toHaveValue(84);
      fireEvent.change(heightInput, { target: { value: '9999' } });
      fireEvent.keyDown(heightInput, { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(441, 357, 350);
    });

    it('does not commit when the height is invalid', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...heightProps} onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));

      fireEvent.change(screen.getByLabelText('Height mm'), { target: { value: 'abc' } });
      fireEvent.keyDown(screen.getByLabelText('Height mm'), { key: 'Enter' });

      expect(onCommit).not.toHaveBeenCalled();
    });

    it('keeps the current height when its field is emptied and the width changes', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...heightProps} onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));

      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      fireEvent.change(screen.getByLabelText('Height mm'), { target: { value: '' } });
      fireEvent.keyDown(screen.getByLabelText('Height mm'), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(500, 357, 84);
    });

    it.each([
      ['Depth mm', 'Width mm', '500', [500, 357, 84]],
      ['Width mm', 'Depth mm', '400', [441, 400, 84]],
    ])(
      'keeps the current value when %s is emptied, and commits %s',
      (emptied, typed, value, mm) => {
        const onCommit = vi.fn();
        render(<EditableDimensions {...heightProps} onCommit={onCommit} />);
        fireEvent.click(screen.getByRole('button'));

        fireEvent.change(screen.getByLabelText(typed), { target: { value } });
        fireEvent.change(screen.getByLabelText(emptied), { target: { value: '' } });
        fireEvent.keyDown(screen.getByLabelText(emptied), { key: 'Enter' });

        expect(onCommit).toHaveBeenCalledExactlyOnceWith(...mm);
      }
    );
  });
  // The caller snaps a committed value to a grid, so a commit with no edit
  // would resize what the user measured.
  it('does not commit when opened and dismissed without an edit', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const depthInput = screen.getByLabelText('Depth mm');
    fireEvent.keyDown(depthInput, { key: 'Enter' });
    fireEvent.blur(depthInput, { relatedTarget: document.body });

    expect(onCommit).not.toHaveBeenCalled();
  });

  it('treats a value edited back to its starting point as no edit', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    fireEvent.change(widthInput, { target: { value: '450' } });
    fireEvent.change(widthInput, { target: { value: '441' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    // Back at the starting value: nothing to apply.
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('treats a re-typed identical measurement as no edit', () => {
    const onCommit = vi.fn();
    render(<EditableDimensions {...defaultProps} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button'));

    const widthInput = screen.getByLabelText('Width mm');
    // Same measurement, different string — the field only ever showed "441".
    fireEvent.change(widthInput, { target: { value: '441.00' } });
    fireEvent.keyDown(widthInput, { key: 'Enter' });

    expect(onCommit).not.toHaveBeenCalled();
  });

  describe('in another unit', () => {
    it('shows centimeters at rest and while editing', () => {
      render(<EditableDimensions {...defaultProps} unit="cm" unitSymbol="cm" />);
      expect(screen.getByRole('button', { name: /^Edit dimensions/ })).toHaveTextContent(
        /44\.1\s*×\s*35\.7\s*cm/
      );
      fireEvent.click(screen.getByRole('button'));
      expect(screen.getByLabelText('Width mm')).toHaveValue(44.1);
    });

    it('commits typed centimeters as millimeters', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...defaultProps} unit="cm" onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));
      const widthInput = screen.getByLabelText('Width mm');
      fireEvent.change(widthInput, { target: { value: '43' } });
      fireEvent.keyDown(widthInput, { key: 'Enter' });
      expect(onCommit).toHaveBeenCalledWith(430, 357);
    });

    it('commits typed inches as millimeters', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...defaultProps} unit="in" onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));
      const depthInput = screen.getByLabelText('Depth mm');
      fireEvent.change(depthInput, { target: { value: '15' } });
      fireEvent.keyDown(depthInput, { key: 'Enter' });
      expect(onCommit).toHaveBeenCalledWith(441, 381);
    });

    it('keeps an unchanged width exact when it is retyped with a trailing zero', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...defaultProps} unit="in" onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '17.3620' } });
      const depthInput = screen.getByLabelText('Depth mm');
      fireEvent.change(depthInput, { target: { value: '15' } });
      fireEvent.keyDown(depthInput, { key: 'Enter' });
      expect(onCommit).toHaveBeenCalledWith(441, 381);
    });

    it('does not commit when the shown inch value is typed again', () => {
      const onCommit = vi.fn();
      render(<EditableDimensions {...defaultProps} unit="in" onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button'));
      const widthInput = screen.getByLabelText('Width mm');
      fireEvent.change(widthInput, { target: { value: '17.362' } });
      fireEvent.keyDown(widthInput, { key: 'Enter' });
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  describe('with a unit switch', () => {
    it('renders no unit control without onUnitChange', () => {
      render(<EditableDimensions {...defaultProps} initialEditing />);
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
      expect(screen.getByRole('group', { name: /^Edit dimensions/ })).toHaveTextContent('mm');
    });

    it('shows the units as a group named Measure in, with the current one selected', () => {
      render(
        <EditableDimensions {...defaultProps} unit="cm" onUnitChange={vi.fn()} initialEditing />
      );
      const group = screen.getByRole('radiogroup', { name: 'Measure in' });
      expect(group).toBeInTheDocument();
      const options = screen.getAllByRole('radio');
      expect(options.map((option) => option.textContent)).toEqual(['mm', 'cm', 'in']);
      expect(screen.getByRole('radio', { name: 'cm' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('radio', { name: 'mm' })).toHaveAttribute('aria-checked', 'false');
    });

    it('converts the typed values to the picked unit and reports it', () => {
      const onUnitChange = vi.fn();
      render(<EditableDimensions {...defaultProps} onUnitChange={onUnitChange} initialEditing />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      fireEvent.change(screen.getByLabelText('Depth mm'), { target: { value: '400' } });

      fireEvent.click(screen.getByRole('radio', { name: 'cm' }));

      expect(onUnitChange).toHaveBeenCalledWith('cm');
      expect(screen.getByLabelText('Width mm')).toHaveValue(50);
      expect(screen.getByLabelText('Depth mm')).toHaveValue(40);
    });

    it('commits the switched values in mm once the unit follows', () => {
      const onCommit = vi.fn();
      const props = { ...defaultProps, onCommit, onUnitChange: vi.fn(), initialEditing: true };
      const { rerender } = render(<EditableDimensions {...props} />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      fireEvent.change(screen.getByLabelText('Depth mm'), { target: { value: '400' } });
      fireEvent.click(screen.getByRole('radio', { name: 'cm' }));

      rerender(<EditableDimensions {...props} unit="cm" />);
      fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(500, 400);
    });

    it('commits the typed mm exactly after a switch to inches', () => {
      const onCommit = vi.fn();
      const props = { ...defaultProps, onCommit, onUnitChange: vi.fn(), initialEditing: true };
      const { rerender } = render(<EditableDimensions {...props} />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '600' } });
      fireEvent.change(screen.getByLabelText('Depth mm'), { target: { value: '450' } });
      fireEvent.click(screen.getByRole('radio', { name: 'in' }));
      rerender(<EditableDimensions {...props} unit="in" />);

      expect(screen.getByLabelText('Width mm')).toHaveValue(23.622);
      fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(600, 450);
    });

    it('keeps the typed mm exact across two switches', () => {
      const onCommit = vi.fn();
      const props = { ...defaultProps, onCommit, onUnitChange: vi.fn(), initialEditing: true };
      const { rerender } = render(<EditableDimensions {...props} />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '600' } });
      fireEvent.change(screen.getByLabelText('Depth mm'), { target: { value: '450' } });
      fireEvent.click(screen.getByRole('radio', { name: 'in' }));
      rerender(<EditableDimensions {...props} unit="in" />);
      fireEvent.click(screen.getByRole('radio', { name: 'cm' }));
      rerender(<EditableDimensions {...props} unit="cm" />);
      fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(600, 450);
    });

    it('commits a value retyped after a switch as typed', () => {
      const onCommit = vi.fn();
      const props = { ...defaultProps, onCommit, onUnitChange: vi.fn(), initialEditing: true };
      const { rerender } = render(<EditableDimensions {...props} />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '600' } });
      fireEvent.click(screen.getByRole('radio', { name: 'cm' }));
      rerender(<EditableDimensions {...props} unit="cm" />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '55' } });
      fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(550, expect.any(Number));
    });

    it('keeps the editor open without committing when a unit is picked', () => {
      const onCommit = vi.fn();
      render(
        <EditableDimensions
          {...defaultProps}
          onCommit={onCommit}
          onUnitChange={vi.fn()}
          initialEditing
        />
      );
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      const inches = screen.getByRole('radio', { name: 'in' });
      fireEvent.blur(screen.getByLabelText('Width mm'), { relatedTarget: inches });
      fireEvent.click(inches);

      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Width mm')).toBeInTheDocument();
    });

    it('keeps focus in the field when a unit is pressed', () => {
      render(<EditableDimensions {...defaultProps} onUnitChange={vi.fn()} initialEditing />);
      expect(fireEvent.mouseDown(screen.getByRole('radio', { name: 'cm' }))).toBe(false);
    });

    it('leaves a blank width blank after a switch', () => {
      render(<EditableDimensions {...defaultProps} onUnitChange={vi.fn()} initialEditing />);
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '' } });

      fireEvent.click(screen.getByRole('radio', { name: 'in' }));

      expect(screen.getByLabelText('Width mm')).toHaveValue(null);
      expect(screen.getByLabelText('Depth mm')).toHaveValue(14.055);
    });

    it('does not commit untouched values after switching from inches to mm', () => {
      const onCommit = vi.fn();
      const props = {
        ...defaultProps,
        widthMm: 420,
        depthMm: 357,
        unit: 'in' as const,
        onCommit,
        onUnitChange: vi.fn(),
        initialEditing: true,
      };
      const { rerender } = render(<EditableDimensions {...props} />);
      fireEvent.click(screen.getByRole('radio', { name: 'mm' }));
      rerender(<EditableDimensions {...props} unit="mm" />);

      expect(screen.getByLabelText('Width mm')).toHaveValue(420);
      fireEvent.keyDown(screen.getByLabelText('Width mm'), { key: 'Enter' });

      expect(onCommit).not.toHaveBeenCalled();
    });

    it('cancels on Escape while a unit button has focus', () => {
      const onCommit = vi.fn();
      render(
        <EditableDimensions
          {...defaultProps}
          onCommit={onCommit}
          onUnitChange={vi.fn()}
          initialEditing
        />
      );
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      fireEvent.keyDown(screen.getByRole('radio', { name: 'cm' }), { key: 'Escape' });

      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Width mm')).not.toBeInTheDocument();
    });

    it('commits on Enter while a unit button has focus', () => {
      const onCommit = vi.fn();
      render(
        <EditableDimensions
          {...defaultProps}
          onCommit={onCommit}
          onUnitChange={vi.fn()}
          initialEditing
        />
      );
      fireEvent.change(screen.getByLabelText('Width mm'), { target: { value: '500' } });
      fireEvent.keyDown(screen.getByRole('radio', { name: 'cm' }), { key: 'Enter' });

      expect(onCommit).toHaveBeenCalledWith(500, expect.any(Number));
    });
  });

  it('names the button with its action and the size it shows', () => {
    render(<EditableDimensions {...defaultProps} />);
    expect(screen.getByRole('button')).toHaveAccessibleName(/^Edit dimensions 441\s*×\s*357\s*mm/);
  });
});
