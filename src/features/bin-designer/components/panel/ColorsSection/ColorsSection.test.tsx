import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { ColorsSection } from './ColorsSection';
import { DEFAULT_SETTINGS, useSettingsStore } from '@/core/store';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { makeUniformLipCells } from '@/features/bin-designer/types/featureColors';
import en from '@/i18n/locales/en';
import { floorTopMm } from '@/shared/utils/floorBand';
import type {
  FeatureColorConfig,
  LipColorConfig,
} from '@/features/bin-designer/types/featureColors';

const SINGLE = '#d4d8dc';

function lip(
  cells: Record<string, string> = {},
  corners: 1 | 2 | 4 = 1,
  bands: 1 | 2 | 4 = 1
): LipColorConfig {
  return { corners, bands, cells: { ...makeUniformLipCells(SINGLE), ...cells } };
}

function colors(overrides: Partial<FeatureColorConfig> = {}): FeatureColorConfig {
  return {
    enabled: true,
    body: SINGLE,
    lip: lip(),
    labelTab: SINGLE,
    base: SINGLE,
    scoop: SINGLE,
    dividers: SINGLE,
    text: SINGLE,
    lid: SINGLE,
    topAccent: { enabled: false, heightMm: 2, color: SINGLE },
    ...overrides,
  };
}

describe('ColorsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: false },
        featureColors: colors({
          body: '#3b82f6',
          lip: lip(makeUniformLipCells('#ef4444')),
          labelTab: '#22c55e',
        }),
      },
      ui: { ...DEFAULT_UI_STATE },
    });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
  });

  it('renders Body, Lip, Base, and Label tab rows when active', () => {
    render(<ColorsSection />);
    expect(screen.getByText('Body')).toBeDefined();
    expect(screen.getByText('Stacking lip')).toBeDefined();
    expect(screen.getByText('Base')).toBeDefined();
    expect(screen.getByText('Label tab')).toBeDefined();
  });

  it('hides Lip row when stacking lip is off', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
        featureColors: colors(),
      },
    });
    render(<ColorsSection />);
    expect(screen.queryByText('Stacking lip')).toBeNull();
  });

  it('hides Label tab row when labels are off', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
        featureColors: colors(),
      },
    });
    render(<ColorsSection />);
    expect(screen.queryByText('Label tab')).toBeNull();
  });

  it('offers the Text color for wall text on a bin with no label tabs', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
        featureColors: colors(),
      },
    });
    const { unmount } = render(<ColorsSection />);
    expect(screen.queryByRole('button', { name: /^Text:/ })).toBeNull();
    unmount();

    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({ params: { ...params, surfaceText: { walls: { front: 'AB' } } } });
    render(<ColorsSection />);
    expect(screen.getByRole('button', { name: /^Text:/ })).toBeDefined();
    expect(screen.queryByText('Add-ons')).toBeNull();
  });

  it('applies a saved palette with its Text colour, and keeps Text when the palette has none', () => {
    const palette = (id: string, text?: string) => ({
      id,
      name: id,
      createdAt: new Date().toISOString(),
      colors: { ...colors(), ...(text ? { text } : {}) },
    });
    const { text: _omit, ...withoutText } = colors();
    useSettingsStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        savedColorPalettes: [
          palette('Inky', '#111111'),
          { ...palette('Legacy'), colors: withoutText },
        ],
      },
    });
    render(<ColorsSection />);
    fireEvent.click(screen.getByLabelText('More actions'));
    fireEvent.click(screen.getByText('Inky'));
    expect(useDesignerStore.getState().params.featureColors.text).toBe('#111111');

    fireEvent.click(screen.getByLabelText('More actions'));
    fireEvent.click(screen.getByText('Legacy'));
    expect(useDesignerStore.getState().params.featureColors.text).toBe('#111111');
  });

  it('hides the Interior group entirely when neither scoop nor dividers are active', () => {
    render(<ColorsSection />);
    // No scoop, no multi-cell compartments → no Interior section
    expect(screen.queryByText('Interior')).toBeNull();
  });

  it('shows the Interior group with Scoop row when scoop is enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
        featureColors: colors(),
      },
    });
    render(<ColorsSection />);
    expect(screen.getByText('Interior')).toBeDefined();
    expect(screen.getByText('Scoop')).toBeDefined();
  });

  it('shows the Dividers row when compartments contain multiple groups', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
        featureColors: colors(),
      },
    });
    render(<ColorsSection />);
    expect(screen.getByText('Dividers')).toBeDefined();
  });

  describe('lip color grid', () => {
    it('shows a single "Stacking lip" cell at 1×1 (no corner labels)', () => {
      render(<ColorsSection />);
      expect(screen.queryByText('Front-left')).toBeNull();
      expect(screen.queryByText('Front-right')).toBeNull();
      expect(screen.queryByText('Back-right')).toBeNull();
      expect(screen.queryByText('Back-left')).toBeNull();
    });

    it('exposes the four corner cells at 4 corners', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
          featureColors: colors({ lip: lip({}, 4, 1) }),
        },
      });
      render(<ColorsSection />);
      expect(screen.getByText('Front-left')).toBeDefined();
      expect(screen.getByText('Front-right')).toBeDefined();
      expect(screen.getByText('Back-right')).toBeDefined();
      expect(screen.getByText('Back-left')).toBeDefined();
    });

    it('writes the canonical lip cell on change (no mirroring)', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
          featureColors: colors({ lip: lip(makeUniformLipCells('#aaaaaa')) }),
        },
      });
      render(<ColorsSection />);

      // Drive a real commit through the rendered cell → ColorPicker pipeline.
      fireEvent.click(screen.getByRole('button', { name: /Stacking lip/ }));
      fireEvent.click(screen.getByTitle('Red')); // #ef4444 preset

      const after = useDesignerStore.getState().params.featureColors;
      expect(after.lip.cells['lip:frontLeft:0']).toBe('#ef4444');
    });
  });

  describe('enable toggle', () => {
    it('hides zone editors and shows the hint when featureColors.enabled is false', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
          featureColors: colors({ enabled: false }),
        },
      });
      render(<ColorsSection />);
      // Toggle is off → zone rows and the actions menu must not appear.
      expect(screen.queryByText('Body')).toBeNull();
      expect(screen.queryByText('Stacking lip')).toBeNull();
      expect(screen.queryByText('Label tab')).toBeNull();
      // The hint copy should be visible to explain the off state.
      expect(screen.getByText(/multi-color 3MF/)).toBeDefined();
    });

    it('exposes the toggle with aria-checked reflecting enabled state', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, featureColors: colors({ enabled: false }) },
      });
      render(<ColorsSection />);
      const [sw] = screen.getAllByRole('switch');
      expect(sw.getAttribute('aria-checked')).toBe('false');
    });

    it('flips featureColors.enabled and preserves zone colors when toggled', () => {
      // Seed with diverged colors + enabled:true so we can verify that toggling
      // off doesn't reset them — the toggle is a gate, not a reset button.
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          featureColors: colors({
            body: '#3b82f6',
            labelTab: '#22c55e',
            enabled: true,
          }),
        },
      });
      render(<ColorsSection />);
      fireEvent.click(screen.getAllByRole('switch')[0]);
      const after = useDesignerStore.getState().params.featureColors;
      expect(after.enabled).toBe(false);
      expect(after.body).toBe('#3b82f6');
      expect(after.labelTab).toBe('#22c55e');
    });
  });

  // The band is absent on a fresh design; the store updater has to seed a full
  // config so the first click never writes a partial into params.
  it('seeds a complete bottom band the first time it is enabled', () => {
    render(<ColorsSection />);
    expect(useDesignerStore.getState().params.featureColors.bottomAccent).toBeUndefined();
    fireEvent.click(screen.getByRole('switch', { name: 'Bottom accent' }));
    expect(useDesignerStore.getState().params.featureColors.bottomAccent).toEqual({
      enabled: true,
      heightMm: 2,
      color: SINGLE,
    });
  });

  it('sets the bottom band to the floor, follows the texture, and stops at a new height', () => {
    render(<ColorsSection />);
    const band = () => useDesignerStore.getState().params.featureColors.bottomAccent;
    fireEvent.click(screen.getByRole('switch', { name: 'Bottom accent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Up to the floor' }));
    const floor = floorTopMm(useDesignerStore.getState().params);
    expect(band()).toMatchObject({ heightMode: 'floor', heightMm: floor });

    const setParams = useDesignerStore.getState().setParams;
    act(() => setParams({ floorTexture: { pattern: 'diamond' } }));
    expect(band()?.heightMm).toBeGreaterThan(floor ?? 0);

    fireEvent.change(screen.getByRole('slider', { name: 'Band height' }), {
      target: { value: '3' },
    });
    expect(band()).toEqual({ enabled: true, heightMm: 3, color: SINGLE });
    expect(screen.getByRole('button', { name: 'Up to the floor' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('clamps a stored band taller than the bin down to the wall top', () => {
    useDesignerStore.setState({
      params: {
        ...useDesignerStore.getState().params,
        height: 1,
        heightUnitMm: 7,
        featureColors: colors({ bottomAccent: { enabled: true, heightMm: 50, color: '#0000ff' } }),
      },
    });
    render(<ColorsSection />);
    expect(useDesignerStore.getState().params.featureColors.bottomAccent?.heightMm).toBe(7);
  });

  it('plays a clip of multi-color from the dot beside its toggle', () => {
    render(<ColorsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Multi-color' }));
    expect(screen.getByText(en['binDesigner.featureTip.multiColor'])).toBeInTheDocument();
  });
});
