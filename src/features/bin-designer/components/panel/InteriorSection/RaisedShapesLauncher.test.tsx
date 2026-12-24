import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/shared/types/bin';
import { RaisedShapesLauncher } from './RaisedShapesLauncher';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
const view = vi.hoisted(() => ({ isDesktop: true }));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isDesktop: view.isDesktop }),
}));

function setBase(base: Partial<BinParams['base']>): void {
  useDesignerStore.setState((s) => ({
    params: { ...s.params, base: { ...s.params.base, ...base } },
  }));
}

describe('RaisedShapesLauncher', () => {
  beforeEach(() => {
    view.isDesktop = true;
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('opens the cutout editor on the raised board', () => {
    render(<RaisedShapesLauncher />);
    fireEvent.click(screen.getByRole('button', { name: /binDesigner.raisedShapes.title/ }));
    const { ui } = useDesignerStore.getState();
    expect(ui.cutoutEditorOpen).toBe(true);
    expect(ui.cutoutTarget).toBe('raised');
  });

  it('says why it is closed while the floor pattern is on', () => {
    useDesignerStore.setState((s) => ({
      params: { ...s.params, floorPattern: { enabled: true, pattern: 'round', scale: 0.5 } },
    }));
    render(<RaisedShapesLauncher />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('binDesigner.floorPatternDisablesRaisedShapes')).toBeInTheDocument();
  });

  it.each<[string, Partial<BinParams['base']>]>([
    ['a base-only tile', { tile: true }],
    ['an open lite floor', { lightweight: true, lightweightMode: 'interior' }],
  ])('says why it is closed on %s', (_name, base) => {
    setBase(base);
    render(<RaisedShapesLauncher />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('binDesigner.raisedShapes.noFloor')).toBeInTheDocument();
  });

  it('opens nothing off desktop, where the editor does not show', () => {
    view.isDesktop = false;
    render(<RaisedShapesLauncher />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutoutDesktopOnly')).toBeInTheDocument();
    expect(useDesignerStore.getState().ui.cutoutTarget).toBe('bin');
  });
});
