import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { WallTextureSection } from './WallTextureSection';

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, string | number>): string =>
      vars ? `${key} ${Object.values(vars).join(' ')}` : key,
}));

const SPACER = { base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } };
const TEXTURED: Partial<BinParams> = { wallThickness: 2, wallTexture: { pattern: 'diamond' } };

function show(over: Partial<BinParams> = {}): () => void {
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, ...over } });
  return render(<WallTextureSection />).unmount;
}

const params = (): BinParams => useDesignerStore.getState().params;
const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: 'binDesigner.wallTexture.title' });
const side = (name: string): HTMLElement =>
  screen.getByRole('switch', { name: `binDesigner.overhang.side.${name}` });
const text = (pattern: RegExp): HTMLElement | null => screen.queryByText(pattern);

beforeEach(() => useDesignerStore.setState({ currentDesignId: 'a' }));

describe('WallTextureSection', () => {
  it('turns on, says what it did to a thin wall, and turns off', () => {
    show({ wallThickness: 1.2 });
    expect(screen.getByText('settings.experimental')).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(text(/^binDesigner\.wallTexture\.raised 1\.2 2$/)).toBeInTheDocument();
    expect(text(/wallTexture\.thinWall/)).toBeNull();
    fireEvent.click(toggle());
    expect('wallTexture' in params() && params().wallTexture !== undefined).toBe(false);
  });

  it('writes the shape, the size and the walls', () => {
    show(TEXTURED);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ribs' } });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    fireEvent.click(side('back'));
    expect(params().wallTexture).toEqual({
      pattern: 'ribs',
      scale: 0.55,
      sides: { left: true, right: true, front: true, back: false },
    });
    expect(side('back')).not.toBeChecked();
  });

  it('says how deep the texture goes, or why the bin has none', () => {
    const none = { left: false, right: false, front: false, back: false };
    let hide = show(TEXTURED);
    expect(text(/^binDesigner\.wallTexture\.hint \d\.\d$/)).toBeInTheDocument();
    hide();
    hide = show({ ...TEXTURED, wallTexture: { pattern: 'ribs', sides: none } });
    expect(text(/wallTexture\.noSide/)).toBeInTheDocument();
    hide();
    show({
      ...TEXTURED,
      width: 0.5,
      depth: 0.5,
      height: 1,
      wallTexture: { pattern: 'ribs', scale: 1 },
    });
    expect(text(/wallTexture\.noRoom/)).toBeInTheDocument();
  });

  it('offers a thicker wall when the wall is thin', () => {
    show({ ...TEXTURED, wallThickness: 0.8 });
    expect(text(/wallTexture\.hint/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /wallTexture\.thicken 2/ }));
    expect(params().wallThickness).toBe(2);
    expect(text(/wallTexture\.thinWall/)).toBeNull();
  });

  it('says that walls with holes have little texture', () => {
    const wallPattern = { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true };
    show({ ...TEXTURED, wallPattern });
    expect(text(/wallTexture\.holes/)).toBeInTheDocument();
    expect(text(/wallTexture\.noRoom/)).toBeNull();
  });

  it('is locked with a reason on a bin with no walls, but lets a stored texture go', () => {
    const hide = show(SPACER);
    expect(toggle()).toBeDisabled();
    hide();
    show({ ...SPACER, ...TEXTURED });
    expect(text(/lowFront\.unavailable binDesigner\.spacer/)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(toggle());
    expect(params().wallTexture).toBeUndefined();
  });
});
