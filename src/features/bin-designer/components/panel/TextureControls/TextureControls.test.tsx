import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TextureControls } from './TextureControls';

vi.mock('@/i18n', () => ({ useTranslation: () => (key: string) => key }));

const shape = (): HTMLElement =>
  screen.getByRole('combobox', { name: 'binDesigner.texture.pattern' });

describe('TextureControls', () => {
  it('shows a texture with no stored size at the middle of the range', () => {
    render(<TextureControls texture={{ pattern: 'ribs' }} onChange={vi.fn()} />);
    expect(screen.getByRole('slider')).toHaveValue('50');
    expect(shape()).toHaveValue('ribs');
  });

  it('gives only what changed, with the size from 0 to 1', () => {
    const onChange = vi.fn();
    render(<TextureControls texture={{ pattern: 'diamond', scale: 1 }} onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith({ scale: 0.95 });
    expect(onChange.mock.calls.every(([{ scale }]) => scale <= 1)).toBe(true);
    fireEvent.change(shape(), { target: { value: 'ribs' } });
    expect(onChange).toHaveBeenLastCalledWith({ pattern: 'ribs' });
  });

  it('holds a typed size at its limits, and writes nothing for a word', () => {
    const onChange = vi.fn();
    render(<TextureControls texture={{ pattern: 'diamond' }} onChange={onChange} />);
    const type = (value: string): void => {
      fireEvent.click(screen.getByRole('button', { name: /binDesigner\.texture\.size/ }));
      const field = screen.getByRole('textbox');
      fireEvent.change(field, { target: { value } });
      fireEvent.keyDown(field, { key: 'Enter' });
    };
    type('140');
    expect(onChange).toHaveBeenLastCalledWith({ scale: 1 });
    type('-5');
    expect(onChange).toHaveBeenLastCalledWith({ scale: 0 });
    onChange.mockClear();
    type('bold');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('writes nothing when the shape is picked again', () => {
    const onChange = vi.fn();
    render(<TextureControls texture={{ pattern: 'diamond' }} onChange={onChange} />);
    fireEvent.change(shape(), { target: { value: 'diamond' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('turns straight edges on, and takes the setting away again', () => {
    const onChange = vi.fn();
    const edges = (): HTMLElement =>
      screen.getByRole('switch', { name: 'binDesigner.texture.straightEdges' });
    const { rerender } = render(
      <TextureControls texture={{ pattern: 'ribs' }} onChange={onChange} />
    );
    expect(edges()).not.toBeChecked();
    fireEvent.click(edges());
    expect(onChange).toHaveBeenLastCalledWith({ straightEdges: true });
    rerender(
      <TextureControls texture={{ pattern: 'ribs', straightEdges: true }} onChange={onChange} />
    );
    expect(edges()).toBeChecked();
    fireEvent.click(edges());
    expect(onChange).toHaveBeenLastCalledWith({ straightEdges: undefined });
  });

  it('offers each texture by name', () => {
    render(<TextureControls texture={{ pattern: 'diamond' }} onChange={vi.fn()} />);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'binDesigner.walls.pattern.diamond',
      'binDesigner.texture.ribs',
    ]);
  });
});
