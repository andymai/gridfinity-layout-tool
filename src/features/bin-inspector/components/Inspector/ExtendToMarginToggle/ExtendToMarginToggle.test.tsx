import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExtendToMarginToggle } from './ExtendToMarginToggle';
import { err, layoutInvalidOperation, ok } from '@/core/result';
import type { LayoutError, Result } from '@/core/result';
import { useToastStore } from '@/core/store';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { liveTextInDisabledTone } from '@/test/textTone';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Drawer, StoredBaseplateParams } from '@/core/types';
import type { OverhangLayout } from '@/shared/utils/drawerMargin';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';

const updateBin = vi.fn((): Result<void, LayoutError> => ok(undefined));
vi.mock('@/shared/contexts/MutationsContext', () => ({
  useMutations: () => ({ updateBin }),
}));

const DRAWER: Drawer = { width: gridUnits(5), depth: gridUnits(4), height: heightUnits(6) };

function baseplate(overrides: Partial<StoredBaseplateParams> = {}): StoredBaseplateParams {
  return {
    magnetHoles: false,
    magnetDiameter: mm(6),
    magnetDepth: mm(2),
    paddingLeft: mm(0),
    paddingRight: mm(0),
    paddingFront: mm(0),
    paddingBack: mm(0),
    ...overrides,
  };
}

function inLayout(baseplateParams: StoredBaseplateParams, heightUnitMm = 7): OverhangLayout {
  return { drawer: DRAWER, baseplateParams, heightUnitMm };
}

function edgeBin(overrides: Partial<Bin> = {}): Bin {
  // Bottom-left corner, linked → abuts the left/front edges.
  return createTestBin({
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    linkedDesignId: designId('d1'),
    ...overrides,
  });
}

function registerDesign(kind: CustomBinRef['kind']): void {
  upsertRegistryEntry({
    id: designId('d1'),
    name: 'd1',
    width: 1,
    depth: 1,
    height: 3,
    kind,
    updatedAt: '2026-10-07T00:00:00.000Z',
  });
}

describe('ExtendToMarginToggle', () => {
  beforeEach(() => {
    updateBin.mockClear();
    resetAllStores();
    localStorage.clear();
    resetCustomBinsCache();
  });

  it('renders nothing for an interior bin (no adjacent margin)', () => {
    const { container } = render(
      <ExtendToMarginToggle
        bin={edgeBin({ x: gridUnits(1), y: gridUnits(1) })}
        layout={inLayout(baseplate({ paddingLeft: mm(3) }))}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows an enabled toggle when the bin abuts a padded edge and is linked', () => {
    render(
      <ExtendToMarginToggle bin={edgeBin()} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />
    );
    const box = screen.getByRole('switch', { name: /extend into drawer margin/i });
    expect(box).toBeDefined();
    expect(box).toBeEnabled();
    expect(screen.getByText(/fills the baseplate/i)).toBeDefined();
  });

  it('dispatches updateBin with the new flag when toggled', () => {
    const bin = edgeBin();
    render(<ExtendToMarginToggle bin={bin} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />);
    fireEvent.click(screen.getByRole('switch', { name: /extend into drawer margin/i }));
    expect(updateBin).toHaveBeenCalledWith(bin.id, { extendToMargin: true });
  });

  it('extends a bin with no design in one click', () => {
    const bin = edgeBin({ linkedDesignId: undefined });
    const { container } = render(
      <ExtendToMarginToggle bin={bin} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />
    );
    fireEvent.click(screen.getByRole('switch', { name: /extend into drawer margin/i }));
    expect(updateBin).toHaveBeenCalledWith(bin.id, { extendToMargin: true });
    expect(screen.getByText(/fills the baseplate/i)).toBeDefined();
    expect(liveTextInDisabledTone(container)).toEqual([]);
  });

  describe('on a bin with an expanded footprint, which the export builds instead', () => {
    const overhang = { left: 4, right: 0, front: 0, back: 0 };
    const show = (over: Partial<Bin>): Bin => {
      const bin = edgeBin({ overhang, ...over });
      render(
        <ExtendToMarginToggle bin={bin} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />
      );
      return bin;
    };

    it('does not turn on, and says what to reset', () => {
      show({ linkedDesignId: undefined });
      expect(screen.getByRole('switch', { name: /extend into drawer margin/i })).toBeDisabled();
      expect(screen.getByText(/reset the expanded footprint/i)).toBeInTheDocument();
    });

    it('still turns off a margin from before', () => {
      const bin = show({ extendToMargin: true });
      fireEvent.click(screen.getByRole('switch', { name: /extend into drawer margin/i }));
      expect(updateBin).toHaveBeenCalledWith(bin.id, { extendToMargin: false });
    });
  });

  it('says why the bin could not change', () => {
    updateBin.mockReturnValueOnce(err(layoutInvalidOperation('bin.update', 'no room')));
    render(
      <ExtendToMarginToggle bin={edgeBin()} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />
    );
    fireEvent.click(screen.getByRole('switch', { name: /extend into drawer margin/i }));
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it.each(['importedMesh', 'assembly'] as const)(
    'disables the toggle with a hint when the linked design is %s',
    (kind) => {
      registerDesign(kind);
      render(
        <ExtendToMarginToggle
          bin={edgeBin()}
          layout={inLayout(baseplate({ paddingLeft: mm(3) }))}
        />
      );
      const box = screen.getByRole('switch', { name: /extend into drawer margin/i });
      expect(box).toBeDisabled();
      expect(screen.getByText(/keep their saved shape/i)).toBeDefined();
      expect(screen.queryByText(/fills the baseplate/i)).toBeNull();
    }
  );

  it('shows a saved flag as off, without taper controls, on an imported mesh', () => {
    registerDesign('importedMesh');
    render(
      <ExtendToMarginToggle
        bin={edgeBin({ extendToMargin: true })}
        layout={inLayout(baseplate({ paddingLeft: mm(3) }))}
      />
    );
    expect(screen.getByRole('switch', { name: /extend into drawer margin/i })).not.toBeChecked();
    expect(screen.queryByRole('switch', { name: /taper walls/i })).toBeNull();
  });

  it('keeps the toggle enabled for a design registered as a parametric bin', () => {
    registerDesign('bin');
    render(
      <ExtendToMarginToggle bin={edgeBin()} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />
    );
    expect(screen.getByRole('switch', { name: /extend into drawer margin/i })).toBeEnabled();
  });

  it('keeps the flare when the taper height changes', () => {
    const bin = edgeBin({
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 6, enabled: true, flare: 4 },
    });
    render(<ExtendToMarginToggle bin={bin} layout={inLayout(baseplate({ paddingLeft: mm(3) }))} />);
    fireEvent.change(screen.getByRole('slider', { name: /taper height/i }), {
      target: { value: '8' },
    });
    expect(updateBin).toHaveBeenCalledWith(bin.id, {
      marginTaper: { profile: 'chamfer', bandHeight: 8, enabled: true, flare: 4 },
    });
  });

  describe('a draft taper', () => {
    const PADDED = baseplate({ paddingLeft: mm(3) });
    const draft = (angleDeg: number, height = 6): Bin =>
      edgeBin({
        height: heightUnits(height),
        extendToMargin: true,
        marginTaper: { profile: 'draft', bandHeight: 6, enabled: true, angleDeg },
      });

    it('takes a lean in degrees in place of the taper height and the flare', () => {
      const bin = draft(3);
      render(<ExtendToMarginToggle bin={bin} layout={inLayout(PADDED)} />);
      expect(screen.queryByText('Taper height')).toBeNull();
      expect(screen.queryByText('Flare')).toBeNull();
      fireEvent.change(screen.getByRole('slider', { name: /lean/i }), { target: { value: '4' } });
      expect(updateBin).toHaveBeenCalledWith(bin.id, {
        marginTaper: { profile: 'draft', bandHeight: 6, enabled: true, angleDeg: 4 },
      });
    });

    it('keeps the rim when a flare becomes a draft', () => {
      const bin = edgeBin({
        height: heightUnits(6),
        extendToMargin: true,
        marginTaper: { profile: 'chamfer', bandHeight: 6, enabled: true, flare: 3.26 },
      });
      render(<ExtendToMarginToggle bin={bin} layout={inLayout(PADDED)} />);
      fireEvent.click(screen.getByRole('radio', { name: 'Draft' }));
      expect(updateBin).toHaveBeenCalledWith(bin.id, {
        marginTaper: expect.objectContaining({ profile: 'draft', angleDeg: 5 }),
      });
    });

    it('says how far the wall can lean when the flare cap holds it', () => {
      render(<ExtendToMarginToggle bin={draft(45, 20)} layout={inLayout(PADDED)} />);
      expect(screen.getByText(/leans at most/i)).toBeDefined();
    });
  });

  it.each([
    [6, 10, '60'],
    [24, 50, String(DESIGNER_CONSTRAINTS.MAX_TAPER_BAND)],
  ])('lets the taper of a %iu bin at %i mm rise to %s mm', (height, unitMm, max) => {
    const bin = edgeBin({
      height: heightUnits(height),
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 6, enabled: true, flare: 3 },
    });
    const layout = inLayout(baseplate({ paddingLeft: mm(3) }), unitMm);
    render(<ExtendToMarginToggle bin={bin} layout={layout} />);
    expect(screen.getByRole('slider', { name: /taper height/i })).toHaveAttribute('max', max);
  });

  describe('on a drawer edge with no padding', () => {
    it('shows only the taper, which turns the margin on with it', () => {
      const bin = edgeBin();
      render(<ExtendToMarginToggle bin={bin} layout={inLayout(baseplate())} />);
      expect(screen.queryByRole('switch', { name: /extend into drawer margin/i })).toBeNull();
      expect(screen.getByText(/no drawer padding here/i)).toBeDefined();
      const taper = screen.getByRole('switch', { name: /taper walls/i });
      expect(taper).not.toBeChecked();
      fireEvent.click(taper);
      expect(updateBin).toHaveBeenCalledWith(bin.id, {
        extendToMargin: true,
        marginTaper: expect.objectContaining({ enabled: true }),
      });
    });

    it('turns both off together', () => {
      const bin = edgeBin({
        extendToMargin: true,
        marginTaper: { profile: 'draft', bandHeight: 6, enabled: true, angleDeg: 2 },
      });
      render(<ExtendToMarginToggle bin={bin} layout={inLayout(baseplate())} />);
      fireEvent.click(screen.getByRole('switch', { name: /taper walls/i }));
      expect(updateBin).toHaveBeenCalledWith(bin.id, {
        extendToMargin: false,
        marginTaper: expect.objectContaining({ enabled: false, angleDeg: 2 }),
      });
    });

    it('shows nothing for a bin with no linked design', () => {
      const { container } = render(
        <ExtendToMarginToggle
          bin={edgeBin({ linkedDesignId: undefined })}
          layout={inLayout(baseplate())}
        />
      );
      expect(container.firstChild).toBeNull();
    });
  });
});
