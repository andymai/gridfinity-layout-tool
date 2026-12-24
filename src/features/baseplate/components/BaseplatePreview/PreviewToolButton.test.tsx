import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ToolButtonForm } from './PreviewToolButton';
import { PreviewToolButton } from './PreviewToolButton';

function renderButton(form: ToolButtonForm) {
  const onClick = vi.fn();
  render(
    <PreviewToolButton
      form={form}
      icon={<svg />}
      text="Top"
      shortcut="3"
      name="Top camera view"
      tooltip="Top (3)"
      onClick={onClick}
      pressed
    />
  );
  return { onClick, button: screen.getByRole('button', { name: 'Top camera view' }) };
}

describe('PreviewToolButton', () => {
  it.each([
    ['labels', 'Top3'],
    ['icons', ''],
    ['touch', ''],
  ] as const)('keeps its name and state as %s', (form, words) => {
    const { button, onClick } = renderButton(form);
    expect(button).toHaveTextContent(words);
    expect(button).toHaveAttribute('title', 'Top (3)');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
