import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WallCutoutsSection } from './WallCutoutsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { wallCutoutTarget } from '@/features/bin-designer/search/controlAvailability';
import type { WallSide } from '@/features/bin-designer/types';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import en from '@/i18n/locales/en';

describe('WallCutoutsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders wall cutouts toggle', () => {
    render(<WallCutoutsSection />);
    const labels = screen.getAllByText('Wall cutouts');
    expect(labels.length).toBeGreaterThanOrEqual(1);
  });

  it('toggles the interior wall cutout through the store', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          interior: { ...DEFAULT_BIN_PARAMS.walls.interior, enabled: false },
        },
      },
    });
    render(<WallCutoutsSection />);

    fireEvent.click(screen.getByRole('switch', { name: 'Interior walls' }));

    expect(useDesignerStore.getState().params.walls.interior.enabled).toBe(true);
  });

  describe('jumped to from the 3D view', () => {
    const linkedBefore = useSettingsStore.getState().settings.wallCutoutsLinked;
    afterEach(() => {
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', linkedBefore);
    });
    const jump = async (side: WallSide | 'linked', linked: boolean): Promise<void> => {
      Element.prototype.scrollIntoView = vi.fn();
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', linked);
      const { walls } = DEFAULT_BIN_PARAMS;
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...walls,
            enabled: true,
            left: { ...walls.left, width: 40 },
            right: { ...walls.right, width: 60 },
            interior: { ...walls.left, width: 80 },
          },
        },
      });
      render(<WallCutoutsSection />);
      await jumpToHelpTarget({ surface: 'binDesigner', controlId: wallCutoutTarget(side) });
    };

    it('puts the keyboard on the size of that wall', async () => {
      await jump('right', false);
      expect(document.activeElement).toHaveValue(60);
    });

    it('puts it on the one size of linked walls', async () => {
      await jump('linked', true);
      expect(document.activeElement).toHaveValue(40);
    });

    it('says why the dividers have no size of their own', async () => {
      await jump('interior', false);
      expect(document.activeElement).toHaveTextContent(
        en['binDesigner.wallCutouts.interiorPathHint']
      );
    });
  });

  describe('interior walls', () => {
    const OFF = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
    const linkedBefore = useSettingsStore.getState().settings.wallCutoutsLinked;
    afterEach(() => {
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', linkedBefore);
    });
    const withInterior = (outerOn: boolean, left = DEFAULT_BIN_PARAMS.walls.left): void => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            left: outerOn ? left : OFF,
            right: OFF,
            interior: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true },
          },
        },
      });
      // Independent, so the interior shows its own size when it has one.
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', false);
    };

    it('replaces its size with a hint once an outer wall is cut', () => {
      withInterior(true);
      render(<WallCutoutsSection />);
      expect(screen.getByText(en['binDesigner.wallCutouts.interiorPathHint'])).toBeDefined();
      // Only the left wall's own span stepper is left.
      expect(screen.getAllByLabelText('Span (%)')).toHaveLength(1);
    });

    it('keeps its size controls with no outer wall cut', () => {
      withInterior(false);
      render(<WallCutoutsSection />);
      expect(screen.queryByText(en['binDesigner.wallCutouts.interiorPathHint'])).toBeNull();
      expect(screen.getAllByLabelText('Span (%)')).toHaveLength(1);
    });

    it('keeps its size controls while the outer cut spans nothing', () => {
      withInterior(true, { ...DEFAULT_BIN_PARAMS.walls.left, width: 0 });
      render(<WallCutoutsSection />);
      expect(screen.queryByText(en['binDesigner.wallCutouts.interiorPathHint'])).toBeNull();
      // The left wall's span stepper, and the interior's own.
      expect(screen.getAllByLabelText('Span (%)')).toHaveLength(2);
    });
  });

  describe('Open side before a wall is picked', () => {
    const OFF = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
    const noWall = (interior = false): void => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            left: OFF,
            right: OFF,
            interior: { ...OFF, enabled: interior },
          },
        },
      });
      render(<WallCutoutsSection />);
    };
    const openSide = (): HTMLElement => screen.getByRole('button', { name: /Open side/ });

    it.each([false, true])('is off and says why, with interior walls %s', (interior) => {
      noWall(interior);
      expect(openSide()).toBeDisabled();
      expect(openSide()).toHaveAccessibleDescription('Pick a wall first');
      expect(screen.getByText('Pick a wall first')).toBeVisible();
    });

    it('works once a wall is picked', () => {
      noWall();
      fireEvent.click(screen.getByRole('switch', { name: 'Front' }));
      expect(screen.queryByText('Pick a wall first')).toBeNull();
      fireEvent.click(openSide());
      expect(useDesignerStore.getState().params.walls.front).toMatchObject({
        enabled: true,
        width: 100,
        depth: 100,
      });
    });
  });

  it('shows side chips and controls when enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
      },
    });

    render(<WallCutoutsSection />);
    // Toggle chips visible (active sides appear twice: chip + section header)
    expect(screen.getAllByText('Left').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Right').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Front')).toBeDefined();
    expect(screen.getByText('Back')).toBeDefined();
    expect(screen.getByText('Interior walls')).toBeDefined();

    // Span/Height labels visible (L/R are enabled by default)
    const spanElements = screen.getAllByText('Span');
    expect(spanElements.length).toBeGreaterThanOrEqual(1);
  });

  describe('unit toggles', () => {
    const enableWalls = (): void => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
        },
      });
    };

    it('switches the height stepper to millimetres and back', () => {
      enableWalls();
      render(<WallCutoutsSection />);

      expect(screen.getByLabelText('Height (%)')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: 'Height unit' }));

      expect(useDesignerStore.getState().params.walls.left.depthMm).toBe(30);
      expect(screen.getByLabelText('Height (mm)')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: 'Height unit' }));
      expect(useDesignerStore.getState().params.walls.left.depthMm).toBeNull();
    });

    it('leaves the span in percent when only the height is switched', () => {
      enableWalls();
      render(<WallCutoutsSection />);

      fireEvent.click(screen.getByRole('button', { name: 'Height unit' }));

      expect(useDesignerStore.getState().params.walls.left.widthMm).toBeNull();
      expect(screen.getByLabelText('Span (%)')).toBeDefined();
    });
  });

  describe('corner radii', () => {
    const enabled = () =>
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
        },
      });

    it('summarises the built-in rule as square shoulders with an auto fillet', () => {
      enabled();
      render(<WallCutoutsSection />);
      expect(screen.getAllByText('Square / Auto').length).toBeGreaterThanOrEqual(1);
    });

    /** The disclosure is collapsed until a radius is set, so open it first. */
    const openCorners = (): void => {
      fireEvent.click(screen.getAllByRole('button', { name: /Corners/ })[0]);
    };

    it('offers only the top radius on a scoop, which has no bottom corner', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true, shape: 'scoop' },
        },
      });
      render(<WallCutoutsSection />);
      expect(screen.getAllByText('Square').length).toBeGreaterThanOrEqual(1);
      openCorners();

      expect(screen.getAllByLabelText('Top corner radius (mm)').length).toBeGreaterThan(0);
      expect(screen.queryByLabelText('Bottom corner radius (mm)')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Auto' })).toBeNull();
    });

    // jsdom performs no layout, so this pins the structure that lets a narrow
    // panel wrap these rows; e2e/bin-designer/panel-layout.spec.ts measures it.
    it('wraps the steppers as groups, keeping each button beside its stepper', () => {
      enabled();
      render(<WallCutoutsSection />);
      openCorners();

      const groupOf = (control: HTMLElement): HTMLElement => {
        // The StepperField root is the shrinkable cell; its group sits above it.
        const group = control.closest('.min-w-0')?.parentElement;
        if (!(group instanceof HTMLElement)) throw new Error('no group');
        return group;
      };
      const span = groupOf(screen.getAllByLabelText('Span (%)')[0]);
      const height = groupOf(screen.getAllByLabelText('Height (%)')[0]);
      const top = groupOf(screen.getAllByLabelText('Top corner radius (mm)')[0]);
      const bottom = groupOf(screen.getAllByLabelText('Bottom corner radius (mm)')[0]);

      expect(span).toContainElement(screen.getAllByRole('button', { name: 'Span unit' })[0]);
      expect(height).toContainElement(screen.getAllByRole('button', { name: 'Height unit' })[0]);
      expect(bottom).toContainElement(screen.getAllByRole('button', { name: 'Auto' })[0]);
      expect(top).not.toBe(bottom);
      expect(span).not.toBe(height);
      for (const group of [span, height, top, bottom]) {
        expect(group.parentElement).toHaveClass('flex-wrap');
      }
    });

    it('writes a top radius to every active side while linked', () => {
      enabled();
      render(<WallCutoutsSection />);
      openCorners();

      const input = screen.getAllByLabelText('Top corner radius (mm)')[0];
      fireEvent.change(input, { target: { value: '4' } });
      fireEvent.blur(input);

      const { walls } = useDesignerStore.getState().params;
      expect(walls.left.cornerRadiusTop).toBe(4);
      expect(walls.right.cornerRadiusTop).toBe(4);
    });

    it('steps the bottom fillet off Auto onto an explicit value', () => {
      enabled();
      render(<WallCutoutsSection />);
      openCorners();
      // Auto is a real state, not a zero, so it has no number to read until
      // the user leaves it — and an untouched design carries no field at all.
      expect(useDesignerStore.getState().params.walls.left.cornerRadiusBottom).toBeUndefined();

      fireEvent.click(screen.getAllByRole('button', { name: 'Auto' })[0]);

      expect(useDesignerStore.getState().params.walls.left.cornerRadiusBottom).toBe(2);
    });

    it('puts the bottom fillet back on Auto', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            left: { ...DEFAULT_BIN_PARAMS.walls.left, cornerRadiusBottom: 3 },
            right: { ...DEFAULT_BIN_PARAMS.walls.right, cornerRadiusBottom: 3 },
          },
        },
      });
      render(<WallCutoutsSection />);

      fireEvent.click(screen.getAllByRole('button', { name: 'Auto' })[0]);

      expect(useDesignerStore.getState().params.walls.left.cornerRadiusBottom).toBeNull();
    });

    it('opens itself when a radius is already set, so the value is never hidden', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            left: { ...DEFAULT_BIN_PARAMS.walls.left, cornerRadiusTop: 4 },
            right: { ...DEFAULT_BIN_PARAMS.walls.right, cornerRadiusTop: 4 },
          },
        },
      });
      render(<WallCutoutsSection />);
      // Auto-opened, so the radius control itself is visible; the compact
      // summary only renders while the disclosure is closed.
      expect(screen.getAllByLabelText('Top corner radius (mm)').length).toBeGreaterThanOrEqual(1);
      const disclosure = screen
        .getAllByRole('button', { name: /corner/i })
        .find((b) => b.getAttribute('aria-expanded') !== null);
      expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it('shows disabled reason for solid bins', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'solid' },
    });

    render(<WallCutoutsSection />);
    expect(screen.getByText(/Not available/)).toBeDefined();
  });

  it('does not show controls when disabled', () => {
    render(<WallCutoutsSection />);
    expect(screen.queryByText('Left')).toBeNull();
  });

  it('renders shape selector buttons when enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
      },
    });

    render(<WallCutoutsSection />);
    expect(screen.getByText('U-shape')).toBeDefined();
    expect(screen.getByText('Scoop')).toBeDefined();
    expect(screen.getByText('Funnel')).toBeDefined();
  });

  it('offers the height on a scoop, whose depth it caps', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true, shape: 'scoop' },
      },
    });

    render(<WallCutoutsSection />);
    expect(screen.getByLabelText('Height (%)')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Height unit' })).toBeDefined();
  });

  it('shows the density hint on a high-compartment bin with cutouts enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 1, rows: 9, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5, 6, 7, 8] },
        walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
      },
    });

    render(<WallCutoutsSection />);
    expect(screen.getByText(/try Interior walls below/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'More information' }));
    expect(screen.getByText(/stack of slats/)).toBeDefined();
  });

  it('hides the density hint on a low-compartment bin', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
      },
    });

    render(<WallCutoutsSection />);
    expect(screen.queryByText(/stack of slats/)).toBeNull();
  });

  it('plays a clip of the feature from the dot beside its toggle', () => {
    render(<WallCutoutsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Wall cutouts' }));
    expect(screen.getByText(en['binDesigner.featureTip.wallCutouts'])).toBeInTheDocument();
  });

  describe('open corner notice', () => {
    const OFF = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
    const OPEN = { ...OFF, enabled: true, width: 100, depth: 100 };
    const notice = en['binDesigner.wallCutouts.openCornerHint'];
    const show = (stackingLip: boolean, left = OPEN): void => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            shape: 'u-shape',
            front: OPEN,
            left,
            right: OFF,
          },
        },
      });
      render(<WallCutoutsSection />);
    };

    it('says that a bin on top has no support there', () => {
      show(true);
      expect(screen.getAllByText(notice)).toHaveLength(1);
    });

    it('is silent without the stacking lip', () => {
      show(false);
      expect(screen.queryByText(notice)).toBeNull();
    });

    it('is silent with one open side', () => {
      show(true, OFF);
      expect(screen.queryByText(notice)).toBeNull();
    });
  });

  describe('open side', () => {
    const linkedBefore = useSettingsStore.getState().settings.wallCutoutsLinked;
    afterEach(() => {
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', linkedBefore);
    });

    it('opens one wall from its own row and shows it as open', () => {
      useSettingsStore.getState().updateSetting('wallCutoutsLinked', false);
      const { walls } = DEFAULT_BIN_PARAMS;
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...walls,
            enabled: true,
            left: { ...walls.left, enabled: false },
            right: { ...walls.right, enabled: false },
            front: { ...walls.front, enabled: true, width: 40, depth: 30 },
            back: { ...walls.back, enabled: true, width: 40, depth: 30 },
          },
        },
      });
      render(<WallCutoutsSection />);

      const openSide = en['binDesigner.wallCutouts.openSide'];
      const front = screen.getByRole('button', {
        name: `${openSide} ${en['binDesigner.wallCutouts.front']}`,
      });
      const back = screen.getByRole('button', {
        name: `${openSide} ${en['binDesigner.wallCutouts.back']}`,
      });
      fireEvent.click(front);

      const next = useDesignerStore.getState().params.walls;
      expect(next.front).toMatchObject({ width: 100, depth: 100 });
      expect(next.back).toMatchObject({ width: 40, depth: 30 });
      expect(front).toHaveAttribute('aria-pressed', 'true');
      expect(back).toHaveAttribute('aria-pressed', 'false');
    });
  });
});
