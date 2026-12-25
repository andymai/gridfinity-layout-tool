import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LidAdvancedFields } from './LidAdvancedFields';
import { useLidSection } from './useLidSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';

function Harness() {
  const { state, handlers, t } = useLidSection();
  return <LidAdvancedFields state={state} handlers={handlers} t={t} />;
}

function seed(lid: Partial<typeof DEFAULT_BIN_PARAMS.lid> = {}) {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, ...lid } },
    ui: { ...DEFAULT_UI_STATE },
  });
}

describe('LidAdvancedFields', () => {
  beforeEach(() => {
    seed();
  });

  it('reveals the plate thickness and seam relief behind the fine-tuning disclosure', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    expect(screen.getByLabelText('Lid top plate thickness in millimeters')).toBeInTheDocument();
    expect(screen.getByText('Relieve interior at the lid seam')).toBeInTheDocument();
  });

  it('floors the plate thickness on a hinged lid and says why', () => {
    seed({ attachment: 'hinge', topThicknessMm: 0.8 });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    const field = screen.getByLabelText('Lid top plate thickness in millimeters');
    expect(field).toHaveValue(3.2);
    expect(field).toHaveAttribute('min', '3.2');
    fireEvent.click(screen.getByRole('button', { name: /About Lid thickness/ }));
    expect(screen.getByText(/Hinged lids start at 3\.2 mm/)).toBeInTheDocument();
  });

  it('keeps the hinge floor where it is when extra height lifts the lid', () => {
    seed({ attachment: 'hinge', extraHeightMm: 20, topThicknessMm: 0.8 });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    const field = screen.getByLabelText('Lid top plate thickness in millimeters');
    expect(field).toHaveAttribute('min', '3.2');
    expect(field).toHaveValue(3.2);
  });

  it('shares the hinge floor with a tray, so the floor knob cannot undercut the plate', () => {
    seed({
      attachment: 'hinge',
      topThicknessMm: 0.8,
      tray: { enabled: true, depthMm: 1, wallMm: 2 },
    });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    const field = screen.getByLabelText('Material left under the tray recess, in millimeters');
    expect(field).toHaveAttribute('min', '2.2');
    expect(field).toHaveValue(2.2);
  });

  it('shows the magnet fields only for a magnetic lid', () => {
    const { unmount } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    expect(screen.queryByRole('slider', { name: 'Magnet diameter' })).toBeNull();
    unmount();

    seed({ attachment: 'magnetic' });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    expect(screen.getByRole('slider', { name: 'Magnet diameter' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Clearance' })).toBeInTheDocument();
  });

  describe('retention magnet diameter', () => {
    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    function openMagnetFields(): void {
      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    }

    const slide = (name: string, value: string): boolean =>
      fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });

    it('adds the clearance to the magnet', () => {
      seed({ attachment: 'magnetic' });
      openMagnetFields();
      slide('Magnet diameter', '8');
      expect(useDesignerStore.getState().params.lid.retentionMagnet).toMatchObject({
        diameter: 8.5,
        clearance: 0.5,
      });
    });

    it('shows the width between the ribs that the base sets for every magnet hole', () => {
      seed({ attachment: 'magnetic' });
      const { params, updateBase } = useDesignerStore.getState();
      expect(params.base.magnetCrushRibs).not.toBe(true);
      updateBase({ magnetCrushRibs: true });
      openMagnetFields();
      expect(screen.getByText('Hole: 6.5mm, 5.9mm between the ribs')).toBeInTheDocument();
    });

    it('stores a clearance of 0, which a reload must not widen again', () => {
      seed({ attachment: 'magnetic' });
      openMagnetFields();
      slide('Clearance', '0');
      const { params } = useDesignerStore.getState();
      expect(params.lid.retentionMagnet).toMatchObject({ diameter: 6, clearance: 0 });
      expect(migrateParams(params).lid.retentionMagnet).toEqual(params.lid.retentionMagnet);
    });

    it('keeps the 0.5mm step on the depth', () => {
      vi.useFakeTimers();
      seed({ attachment: 'magnetic' });
      openMagnetFields();
      fireEvent.click(
        screen.getByRole('button', { name: 'Increase Retention magnet depth in millimeters' })
      );
      act(() => {
        vi.runOnlyPendingTimers();
      });
      expect(useDesignerStore.getState().params.lid.retentionMagnet.depth).toBe(
        DEFAULT_BIN_PARAMS.lid.retentionMagnet.depth + 0.5
      );
      expect(useDesignerStore.getState().params.lid.retentionMagnet.diameter).toBe(
        DEFAULT_BIN_PARAMS.lid.retentionMagnet.diameter
      );
    });
  });

  describe('lid fit clearance', () => {
    const ARIA = 'Lid fit clearance per side in millimeters';

    beforeEach(() => {
      resetAllStores();
      useDesignerStore.setState(useDesignerStore.getInitialState());
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    function openFields(): void {
      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /fine tuning/i }));
    }

    it.each(['magnetic', 'hinge'] as const)(
      'shows the control at 0 mm on a %s lid',
      (attachment) => {
        seed({ attachment });
        openFields();
        const field = screen.getByLabelText(ARIA);
        expect(field).toHaveValue(0);
        expect(field).toHaveAttribute('min', '0');
        expect(field).toHaveAttribute('max', '0.3');
        expect(field).toHaveAttribute('step', '0.05');
      }
    );

    it.each(['friction', 'clickRails', 'slide'] as const)(
      'hides the control on a %s lid',
      (attachment) => {
        seed({ attachment, mateClearanceMm: 0.2 });
        openFields();
        expect(screen.queryByLabelText(ARIA)).toBeNull();
      }
    );

    it('stores the value, regenerates, leaves hinge fit alone, and undoes', () => {
      seed({ attachment: 'hinge' });
      openFields();
      const epoch = useDesignerStore.getState().generation.epoch;
      const field = screen.getByLabelText(ARIA);
      fireEvent.change(field, { target: { value: '0.15' } });
      fireEvent.blur(field);

      const { params, generation } = useDesignerStore.getState();
      expect(params.lid.mateClearanceMm).toBe(0.15);
      expect(params.lid.hinge).toBeUndefined();
      expect(generation.epoch).toBeGreaterThan(epoch);

      act(() => {
        useDesignerStore.getState().undo();
      });
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBeUndefined();
    });

    it('clamps to 0.30 mm and drops the key at 0', () => {
      seed({ attachment: 'magnetic' });
      openFields();
      const field = screen.getByLabelText(ARIA);
      fireEvent.change(field, { target: { value: '0.5' } });
      fireEvent.blur(field);
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBe(0.3);

      fireEvent.change(field, { target: { value: '0' } });
      fireEvent.blur(field);
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBeUndefined();
    });

    it('shows the snapped value when a typed entry snaps back to the stored one', () => {
      seed({ attachment: 'magnetic', mateClearanceMm: 0.1 });
      openFields();
      const field = screen.getByLabelText(ARIA);
      fireEvent.change(field, { target: { value: '0.12' } });
      fireEvent.blur(field);
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBe(0.1);
      expect(field).toHaveValue(0.1);
    });

    it('shows the clamped value when a typed entry above the max meets a stored max', () => {
      seed({ attachment: 'hinge', mateClearanceMm: 0.3 });
      openFields();
      const field = screen.getByLabelText(ARIA);
      fireEvent.change(field, { target: { value: '0.9' } });
      fireEvent.blur(field);
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBe(0.3);
      expect(field).toHaveValue(0.3);
    });

    it('steps by 0.05 mm without float noise', () => {
      vi.useFakeTimers();
      seed({ attachment: 'magnetic', mateClearanceMm: 0.1 });
      openFields();
      fireEvent.click(screen.getByRole('button', { name: `Increase ${ARIA}` }));
      act(() => {
        vi.runOnlyPendingTimers();
      });
      expect(useDesignerStore.getState().params.lid.mateClearanceMm).toBe(0.15);
    });
  });
});
