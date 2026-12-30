import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { FloorTextureSection } from './FloorTextureSection';

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, string | number>): string =>
      vars ? `${key} ${Object.values(vars).join(' ')}` : key,
}));

const SOLID = { base: { ...DEFAULT_BIN_PARAMS.base, solid: true } };

function setParams(over: Partial<BinParams> = {}): void {
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, ...over } });
}

const params = (): BinParams => useDesignerStore.getState().params;
const undoSteps = (): number => useDesignerStore.getState().history.past.length;
const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: 'binDesigner.floorTexture.title' });

beforeEach(() => setParams());

describe('FloorTextureSection', () => {
  it('turns on with diamonds, and turns off in one undo step', () => {
    render(<FloorTextureSection />);
    expect(screen.getByText('settings.experimental')).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(params().floorTexture).toEqual({ pattern: 'diamond' });
    fireEvent.click(toggle());
    expect(params().floorTexture).toBeUndefined();
    useDesignerStore.getState().undo();
    expect(params().floorTexture).toEqual({ pattern: 'diamond' });
  });

  it('writes the shape and the size without losing the other value', () => {
    setParams({ floorTexture: { pattern: 'diamond' } });
    render(<FloorTextureSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.texture.ribs' }));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(params().floorTexture).toEqual({ pattern: 'ribs', scale: 0.55 });
  });

  it('adds no undo step when the shape is picked again', () => {
    setParams({ floorTexture: { pattern: 'diamond' } });
    render(<FloorTextureSection />);
    const before = undoSteps();
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.walls.pattern.diamond' }));
    expect(undoSteps()).toBe(before);
  });

  it('says how high the texture stands, or that the floor is too small for it', () => {
    setParams({ floorTexture: { pattern: 'diamond' } });
    const { unmount } = render(<FloorTextureSection />);
    expect(screen.getByText(/^binDesigner\.floorTexture\.hint \d\.\d$/)).toBeInTheDocument();
    unmount();
    setParams({
      width: 0.5,
      depth: 0.5,
      wallThickness: 8,
      floorTexture: { pattern: 'diamond' },
    });
    render(<FloorTextureSection />);
    expect(screen.getByText('binDesigner.floorTexture.tooSmall')).toBeInTheDocument();
  });

  it('is locked with a reason on a solid bin, but lets a stored texture go', () => {
    setParams(SOLID);
    const { unmount } = render(<FloorTextureSection />);
    expect(toggle()).toBeDisabled();
    unmount();
    setParams({ ...SOLID, floorTexture: { pattern: 'ribs' } });
    render(<FloorTextureSection />);
    expect(screen.getByText('binDesigner.floorTexture.noFloor')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(toggle());
    expect(params().floorTexture).toBeUndefined();
  });
});
