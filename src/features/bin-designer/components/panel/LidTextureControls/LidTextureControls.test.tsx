import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, LidConfig } from '@/features/bin-designer/types';
import { LidTextureControls } from './LidTextureControls';

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, string | number>): string =>
      vars ? `${key} ${Object.values(vars).join(' ')}` : key,
}));

const TEXTURED: Partial<LidConfig> = { topThicknessMm: 2, texture: { pattern: 'diamond' } };

function show(over: Partial<LidConfig> = {}, bin: Partial<BinParams> = {}): void {
  const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: false, ...over };
  useDesignerStore.setState({
    currentDesignId: 'a',
    params: { ...DEFAULT_BIN_PARAMS, ...bin, lid },
  });
  render(<LidTextureControls />);
}

const lid = (): LidConfig => useDesignerStore.getState().params.lid;
const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: 'binDesigner.lidTexture.title' });
const text = (pattern: RegExp): HTMLElement | null => screen.queryByText(pattern);

describe('LidTextureControls', () => {
  it('turns on, says what it did to a thin top, and turns off', () => {
    show();
    expect(screen.getByText('settings.experimental')).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(text(/^binDesigner\.lidTexture\.raised 0\.8 2$/)).toBeInTheDocument();
    expect(text(/^binDesigner\.lidTexture\.hint \d\.\d$/)).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(lid().texture).toBeUndefined();
  });

  it('writes the shape, the size and the border', () => {
    show(TEXTURED);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ribs' } });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('switch', { name: 'binDesigner.texture.straightEdges' }));
    expect(lid().texture).toEqual({ pattern: 'ribs', scale: 0.55, straightEdges: true });
  });

  it('offers a thicker top when the top is thin', () => {
    show({ ...TEXTURED, topThicknessMm: 0.8 });
    expect(text(/lidTexture\.hint/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /lidTexture\.thicken 2/ }));
    expect(lid().topThicknessMm).toBe(2);
    expect(text(/lidTexture\.thin/)).toBeNull();
  });

  it('says that a very small lid has no room', () => {
    const tray = { enabled: true, depthMm: 4, wallMm: 5 };
    show({ ...TEXTURED, tray }, { width: 0.5, depth: 0.5 });
    expect(text(/lidTexture\.noRoom/)).toBeInTheDocument();
  });

  it('is locked under a stack grid, with a button that keeps only the lip', () => {
    show({ stackableTop: true });
    expect(toggle()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.lid.stackLipOnly' }));
    expect(toggle()).toBeEnabled();
  });

  it('lets a texture go that a stack grid covers', () => {
    show({ ...TEXTURED, stackableTop: true });
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(toggle());
    expect(lid().texture).toBeUndefined();
  });
});
