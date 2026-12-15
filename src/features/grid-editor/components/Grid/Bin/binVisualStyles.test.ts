import { describe, expect, it } from 'vitest';
import { binVisualStyles, type BinVisualState } from './binVisualStyles';

const idle: BinVisualState = {
  isGhost: false,
  isSelected: false,
  isFocused: false,
  isHovered: false,
  isBeingDragged: false,
  isCategoryHighlighted: false,
  isRowColHighlighted: false,
  isAnyCategoryHighlighted: false,
  isAnyRowColHighlighted: false,
};

describe('binVisualStyles', () => {
  it('draws the ring of a selected, focused bin along a shape outline too', () => {
    const styles = binVisualStyles({ ...idle, isSelected: true, isFocused: true });
    expect(styles.boxShadow).toContain('#3b82f6');
    expect(styles.shapeStroke).toEqual({
      stroke: '#3b82f6',
      width: 3,
      glow: 'var(--selection-glow)',
    });
    expect(styles.zIndex).toBe(40);
  });

  it('gives a ghost the plain border, no shadow and a low opacity', () => {
    const styles = binVisualStyles({ ...idle, isGhost: true, isSelected: true });
    expect(styles).toMatchObject({
      boxShadow: 'none',
      opacity: 0.3,
      zIndex: 5,
      transform: 'none',
      shapeStroke: { stroke: 'var(--border-on-color)', width: 1 },
    });
  });

  it('dims a bin outside the highlighted category', () => {
    expect(binVisualStyles({ ...idle, isAnyCategoryHighlighted: true }).opacity).toBe(0.4);
    const match = binVisualStyles({
      ...idle,
      isAnyCategoryHighlighted: true,
      isCategoryHighlighted: true,
    });
    expect(match.opacity).toBe(1);
    expect(match.shapeStroke.stroke).toBe('var(--color-accent)');
  });
});
