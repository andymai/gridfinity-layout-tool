import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { hasOwnTextStyle } from '@/features/bin-designer/types';
import { CaptionStyleRow } from './CaptionStyleRow';

describe('hasOwnTextStyle', () => {
  it('counts only a layer with a field', () => {
    expect(hasOwnTextStyle(undefined)).toBe(false);
    expect(hasOwnTextStyle({})).toBe(false);
    expect(hasOwnTextStyle({ depth: 0.6 })).toBe(true);
  });
});

describe('CaptionStyleRow', () => {
  it('says Finish and position and offers no reset without a layer', () => {
    render(
      <CaptionStyleRow layer={undefined} finish="engrave" anchor="center" onReset={vi.fn()}>
        <span>controls</span>
      </CaptionStyleRow>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    expect(screen.getByText('controls')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });

  it('names the finish and position of an own style and resets it', () => {
    const onReset = vi.fn();
    render(
      <CaptionStyleRow
        layer={{ mode: 'emboss' }}
        finish="emboss"
        anchor="top-left"
        onReset={onReset}
      >
        <span>controls</span>
      </CaptionStyleRow>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Emboss, Top left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onReset).toHaveBeenCalledOnce();
  });
});
