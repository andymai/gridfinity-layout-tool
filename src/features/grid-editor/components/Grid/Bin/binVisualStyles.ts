export interface BinVisualState {
  isGhost: boolean;
  isSelected: boolean;
  isFocused: boolean;
  isHovered: boolean;
  isBeingDragged: boolean;
  isCategoryHighlighted: boolean;
  isRowColHighlighted: boolean;
  isAnyCategoryHighlighted: boolean;
  isAnyRowColHighlighted: boolean;
}

export interface BinVisualStyles {
  boxShadow: string;
  opacity: number;
  zIndex: number;
  transform: string;
  /** The ring a plain bin draws as a box shadow, drawn along a custom shape's outline. */
  shapeStroke: { stroke: string; width: number; glow?: string };
}

export function binVisualStyles(state: BinVisualState): BinVisualStyles {
  const {
    isGhost,
    isSelected,
    isFocused,
    isHovered,
    isBeingDragged,
    isCategoryHighlighted,
    isRowColHighlighted,
    isAnyCategoryHighlighted,
    isAnyRowColHighlighted,
  } = state;

  let boxShadow = 'var(--shadow-sm)';
  let shapeStroke: BinVisualStyles['shapeStroke'] = {
    stroke: 'var(--border-on-color)',
    width: 1,
  };
  if (isGhost) {
    boxShadow = 'none';
  } else if (isSelected && isFocused) {
    boxShadow =
      '0 0 0 2px var(--selection-ring), 0 0 0 4px #3b82f6, 0 0 20px var(--selection-glow), var(--shadow-lg)';
    shapeStroke = { stroke: '#3b82f6', width: 3, glow: 'var(--selection-glow)' };
  } else if (isSelected) {
    boxShadow = '0 0 0 2px var(--selection-ring), 0 0 20px var(--selection-glow), var(--shadow-lg)';
    shapeStroke = { stroke: 'var(--selection-ring)', width: 2, glow: 'var(--selection-glow)' };
  } else if (isFocused) {
    boxShadow = '0 0 0 2px #3b82f6, var(--shadow-md)';
    shapeStroke = { stroke: '#3b82f6', width: 2 };
  } else if (isCategoryHighlighted) {
    boxShadow = '0 0 0 2px var(--color-accent), 0 0 12px rgba(34, 197, 94, 0.4)';
    shapeStroke = { stroke: 'var(--color-accent)', width: 2 };
  } else if (isRowColHighlighted) {
    boxShadow = '0 0 0 2px var(--selection-ring), 0 0 12px var(--selection-glow)';
    shapeStroke = { stroke: 'var(--selection-ring)', width: 2 };
  }

  let opacity = 1;
  if (isGhost) opacity = 0.3;
  else if (isBeingDragged) opacity = 0.5;
  else if (isAnyCategoryHighlighted && !isCategoryHighlighted) opacity = 0.4;
  else if (isAnyRowColHighlighted && !isRowColHighlighted) opacity = 0.6;

  let zIndex = 10;
  if (isGhost) zIndex = 5;
  else if (isSelected) zIndex = 40;
  else if (isHovered) zIndex = 30;
  else if (isCategoryHighlighted || isRowColHighlighted) zIndex = 15;

  return {
    boxShadow,
    opacity,
    zIndex,
    transform: !isGhost && isSelected ? 'scale(1.01)' : 'none',
    shapeStroke,
  };
}
