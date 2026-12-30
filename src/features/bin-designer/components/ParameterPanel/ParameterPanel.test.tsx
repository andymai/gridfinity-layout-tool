import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ParameterPanel } from './ParameterPanel';
import { saveViewMode } from './binViewModeStorage';
import { saveLastCategory } from '@/features/bin-designer/components/BinPanelShell/railPrefsStorage';
import { BinFeatureList } from '@/features/bin-designer/components/PreviewCanvas/BinFeatureList';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { partControl } from '@/features/bin-designer/utils/partActions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { helpTargetSelector } from '@/shared/help/helpJumpDispatcher';
import type { BinParams } from '@/shared/types/bin';
import { useDesignerStore } from '../../store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE, DESIGNER_CONSTRAINTS } from '../../constants';

describe('ParameterPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    // Most tests set a control in a section that is folded in the default view.
    saveViewMode('scroll');
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: {
        ...DEFAULT_UI_STATE,
        exportDialogOpen: false,
        designListOpen: false,
        wireframeMode: false,
        halfGridMode: false,
        previewCompartments: null,
        previewSelection: null,
      },
    });
  });

  describe('views', () => {
    const button = (name: string) => screen.getByRole('button', { name });
    const open = () =>
      ['Shape', 'Top', 'Interior', 'Base', 'Text', 'Appearance'].filter(
        (name) => button(name).getAttribute('aria-expanded') === 'true'
      );

    it.each([null, 'grid'])('opens one section at a time with the view stored as %s', (stored) => {
      localStorage.clear();
      if (stored) localStorage.setItem('gridfinity-designer-view-mode-v1', stored);
      render(<ParameterPanel />);
      expect(open()).toEqual(['Shape']);
      expect(button('One section open')).toHaveAttribute('aria-pressed', 'true');
    });

    it('opens all sections on request, and remembers it', () => {
      localStorage.clear();
      const first = render(<ParameterPanel />);
      fireEvent.click(button('All sections open'));
      expect(open()).toHaveLength(6);
      first.unmount();

      render(<ParameterPanel />);
      expect(open()).toHaveLength(6);
      fireEvent.click(button('One section open'));
      expect(open()).toEqual(['Shape']);
    });

    it('goes to the page of the open section, not to the page of an earlier visit', () => {
      saveViewMode('one');
      saveLastCategory('base');
      render(<ParameterPanel />);
      fireEvent.click(button('Interior'));
      fireEvent.click(button('Compact sections'));
      expect(screen.getByRole('tab', { name: 'Interior' })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      fireEvent.click(button('One section open'));
      expect(open()).toEqual(['Interior']);
    });
  });

  describe('the settings of a part of the model', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, feet: 'detachable' },
      compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1] },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true },
      walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true },
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
    };
    const parts = new Map(binParts(params).map((part) => [part.kind, part]));
    const view = { wallCutoutsLinked: true, listsCutouts: false };
    const settingsAt = (control: string) =>
      [
        ...(document
          .querySelector(helpTargetSelector(control))
          ?.querySelectorAll('input, button') ?? []),
      ].filter(
        (setting) =>
          !setting.closest('[aria-hidden="true"], [inert]') &&
          !setting.matches('[role="switch"], [aria-expanded], [aria-haspopup]')
      );

    it.each([...parts])(
      'show after a click on the %s, and are more than a switch',
      async (_, part) => {
        Element.prototype.scrollIntoView = vi.fn();
        saveViewMode('one');
        useDesignerStore.setState({ params });
        render(<ParameterPanel />);
        const { controlId, target } = partControl(part, view);
        jumpToDesignerControl(controlId, target, { focus: false, opensFolds: false });
        await waitFor(() => expect(settingsAt(target ?? controlId)).not.toHaveLength(0));
      }
    );

    it('show for an added scoop, also with the model above the panel as on a phone', async () => {
      Element.prototype.scrollIntoView = vi.fn();
      saveViewMode('one');
      render(
        <>
          <BinFeatureList onEndTool={vi.fn()} onLeave={null} />
          <ParameterPanel />
        </>
      );
      fireEvent.click(screen.getByRole('button', { name: /^(Add )?Finger scoop/ }));
      await waitFor(() => expect(settingsAt('bd-scoop')).not.toHaveLength(0));
    });
  });

  it('drops the community card icon in a narrow panel so the hint keeps one line', () => {
    render(<ParameterPanel />);

    const icon = screen.getByTestId('community-entry-icon');
    // The default panel must keep its icon; only a narrower one drops it.
    expect(icon).toHaveClass('@max-[16rem]:hidden');
    expect(icon.closest('.\\@container')).toContainElement(
      screen.getByText('Bins other makers shared')
    );
  });

  it('switches to the compact rail from the view toggle', () => {
    render(<ParameterPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Compact sections' }));
    expect(screen.getByRole('tab', { name: 'Shape' })).toBeInTheDocument();
  });

  describe('category rail', () => {
    beforeEach(() => {
      saveViewMode('rail');
    });

    it('renders the category rail', () => {
      render(<ParameterPanel />);

      for (const name of ['Shape', 'Top', 'Interior', 'Base', 'Text', 'Appearance']) {
        expect(screen.getByRole('tab', { name })).toBeInTheDocument();
      }
    });

    it('sums up each group in its rail tooltip', () => {
      render(<ParameterPanel />);
      const tips = screen
        .getAllByRole('tab')
        .map((tab) => tab.querySelector('[role="tooltip"]')?.textContent);

      expect(tips).toContain('Top · Stacking lip');
      expect(tips).toContain('Appearance');
      expect(tips.some((tip) => tip?.includes('grid'))).toBe(false);
    });

    it('shows on each page the sections of the matching scroll group', () => {
      const targetsOf = (root: Element): string[] =>
        Array.from(root.querySelectorAll('[data-help-target]')).map(
          (el) => el.getAttribute('data-help-target') ?? ''
        );
      const rail = render(<ParameterPanel />);
      const pages = rail.container.querySelectorAll('[role="tabpanel"]');
      const railTargets = Array.from(pages).map(targetsOf);
      rail.unmount();

      saveViewMode('scroll');
      const scroll = render(<ParameterPanel />);
      const groups = ['Shape', 'Top', 'Interior', 'Base', 'Text', 'Appearance'].map((name) => {
        const header = screen.getByRole('button', { name });
        const region = document.getElementById(header.getAttribute('aria-controls') ?? '');
        return region ? targetsOf(region) : [];
      });
      scroll.unmount();

      expect(railTargets).toHaveLength(6);
      expect(railTargets).toEqual(groups);
      expect(railTargets[1]).toEqual(['bd-top-rim', 'bd-stacking-lip', 'bd-lid']);
      expect(railTargets[4]).toEqual(['bd-wall-text', 'bd-floor-text']);
      expect(railTargets[5]).not.toContain('bd-floor-text');
      expect(railTargets[5]).not.toContain('bd-wall-text');
      const shape = railTargets[0];
      expect(shape.slice(shape.indexOf('bd-wall-cutouts'))).toEqual([
        'bd-wall-cutouts',
        'bd-low-front',
        'bd-handles',
        'bd-pull-tab',
        'bd-print-fit',
        'bd-print-bed',
        'bd-nozzle',
      ]);
      expect(railTargets[3]).not.toContain('bd-top-rim');
    });

    it('starts on Shape with the Selection slot disabled', () => {
      render(<ParameterPanel />);

      expect(screen.getByRole('tab', { name: 'Shape' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Selection' })).toBeDisabled();
    });

    it('switches pages when a category is picked', () => {
      render(<ParameterPanel />);

      fireEvent.click(screen.getByRole('tab', { name: 'Top' }));
      expect(screen.getByRole('tab', { name: 'Top' })).toHaveAttribute('aria-selected', 'true');
      expect(useDesignerStore.getState().ui.activeCategory).toBe('top');
    });

    it('marks the rail item of the group that holds the change', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true },
        },
      });
      render(<ParameterPanel />);
      const dot = (name: string) =>
        screen.getByRole('tab', { name }).querySelector('[data-testid="rail-modified-dot"]');
      expect(dot('Shape')).not.toBeNull();
      expect(dot('Top')).toBeNull();
    });

    it('marks Top, not Base, when the stacking lip is turned off', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
        },
      });
      render(<ParameterPanel />);
      const dot = (name: string) =>
        screen.getByRole('tab', { name }).querySelector('[data-testid="rail-modified-dot"]');
      expect(dot('Top')).not.toBeNull();
      expect(dot('Base')).toBeNull();
    });

    it('marks a category whose params moved off the defaults', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } },
      });
      render(<ParameterPanel />);
      const interiorTab = screen.getByRole('tab', { name: 'Interior' });
      expect(interiorTab.querySelector('[data-testid="rail-modified-dot"]')).not.toBeNull();
      const shapeTab = screen.getByRole('tab', { name: 'Shape' });
      expect(shapeTab.querySelector('[data-testid="rail-modified-dot"]')).toBeNull();
    });
  });

  it('renders dimension and wall controls directly (no section headers)', () => {
    render(<ParameterPanel />);

    // Sections no longer have CollapsibleSection titles — controls render directly
    expect(screen.getByLabelText('Width')).toBeInTheDocument();
    expect(screen.getByText('Wall thickness')).toBeInTheDocument();
  });

  it('renders section headers including lazy-loaded interior', async () => {
    render(<ParameterPanel />);

    await waitFor(() => {
      expect(screen.getByText('Grid dividers')).toBeInTheDocument();
    });
  });

  it('renders dimension sliders', () => {
    render(<ParameterPanel />);

    expect(screen.getByLabelText('Width')).toBeInTheDocument();
    expect(screen.getByLabelText('Depth')).toBeInTheDocument();
    expect(screen.getByLabelText('Height')).toBeInTheDocument();
  });

  it('renders base feature toggles', () => {
    render(<ParameterPanel />);

    // Base section is expanded by default — no tab click needed
    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(screen.getByText('Screw holes')).toBeInTheDocument();
    expect(screen.getByText('Stacking lip')).toBeInTheDocument();
  });

  it('shows mm info for dimensions', () => {
    render(<ParameterPanel />);

    // 84 × 84 × 21 mm = width 2 / depth 2 / height 3 at gridUnitMm 42, heightUnitMm 7.
    expect(screen.getByText(/84\s*×\s*84\s*×\s*21\s*mm/)).toBeInTheDocument();
  });

  it('swap button swaps width and depth values', () => {
    // Set different width and depth so swap is visible
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 4 },
    });
    render(<ParameterPanel />);

    const widthInput = screen.getByLabelText<HTMLInputElement>('Width');
    const depthInput = screen.getByLabelText<HTMLInputElement>('Depth');
    expect(widthInput.value).toBe('2');
    expect(depthInput.value).toBe('4');

    // Click swap button
    const swapBtn = screen.getByLabelText('Swap width and depth');
    fireEvent.click(swapBtn);

    // Values should be swapped
    expect(useDesignerStore.getState().params.width).toBe(4);
    expect(useDesignerStore.getState().params.depth).toBe(2);
  });

  it('toggling magnet holes updates base style', () => {
    render(<ParameterPanel />);

    const magnetToggle = screen.getByRole('switch', { name: 'Magnet holes' });
    fireEvent.click(magnetToggle);

    expect(useDesignerStore.getState().params.base.style).toBe('magnet');
  });

  it('toggling screw holes updates base style', () => {
    render(<ParameterPanel />);

    const screwToggle = screen.getByRole('switch', { name: 'Screw holes' });
    fireEvent.click(screwToggle);

    expect(useDesignerStore.getState().params.base.style).toBe('screw');
  });

  it('toggling both magnet and screw sets magnet_and_screw style', () => {
    render(<ParameterPanel />);

    const magnetToggle = screen.getByRole('switch', { name: 'Magnet holes' });
    const screwToggle = screen.getByRole('switch', { name: 'Screw holes' });

    fireEvent.click(magnetToggle);
    fireEvent.click(screwToggle);

    expect(useDesignerStore.getState().params.base.style).toBe('magnet_and_screw');
  });

  it('toggling stacking lip updates base config', () => {
    render(<ParameterPanel />);

    // Default is stacking lip ON
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(true);

    const lipToggle = screen.getByRole('switch', { name: 'Stacking lip' });
    fireEvent.click(lipToggle);

    expect(useDesignerStore.getState().params.base.stackingLip).toBe(false);
  });

  it('dimension steppers respect constraints (default: whole-unit mode)', () => {
    render(<ParameterPanel />);

    const widthInput = screen.getByLabelText('Width');
    expect(widthInput).toHaveAttribute('min', '1');
    expect(widthInput).toHaveAttribute('max', '50');
    expect(widthInput).toHaveAttribute('step', '1');

    const heightInput = screen.getByLabelText('Height');
    expect(heightInput).toHaveAttribute('min', '2');
    expect(heightInput).toHaveAttribute('max', String(DESIGNER_CONSTRAINTS.MAX_HEIGHT));
    expect(heightInput).toHaveAttribute('step', '1');
  });

  it('dimension steppers use 0.5 step when half-bin mode is enabled', () => {
    useDesignerStore.setState({
      ui: { ...useDesignerStore.getState().ui, halfGridMode: true },
    });
    render(<ParameterPanel />);

    const widthInput = screen.getByLabelText('Width');
    expect(widthInput).toHaveAttribute('min', '0.5');
    expect(widthInput).toHaveAttribute('step', '0.5');

    const depthInput = screen.getByLabelText('Depth');
    expect(depthInput).toHaveAttribute('min', '0.5');
    expect(depthInput).toHaveAttribute('step', '0.5');

    // Height is always integer units regardless of half-bin mode
    const heightInput = screen.getByLabelText('Height');
    expect(heightInput).toHaveAttribute('step', '1');
  });

  describe('conditional magnet/screw sliders', () => {
    it('does not show magnet sliders when magnet is off', () => {
      render(<ParameterPanel />);

      expect(screen.queryByLabelText('Magnet diameter')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Magnet depth')).not.toBeInTheDocument();
    });

    it('shows magnet sliders when magnet is toggled on and Customize clicked', () => {
      render(<ParameterPanel />);

      const magnetToggle = screen.getByRole('switch', { name: 'Magnet holes' });
      fireEvent.click(magnetToggle);

      // Click "Customize" to reveal detailed sliders
      const customizeBtn = screen.getAllByText('Customize')[0];
      fireEvent.click(customizeBtn);

      expect(screen.getByRole('slider', { name: 'Magnet diameter' })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: 'Magnet depth' })).toBeInTheDocument();
    });

    it('does not show screw slider when screw is off', () => {
      render(<ParameterPanel />);

      expect(screen.queryByLabelText('Screw diameter')).not.toBeInTheDocument();
    });

    it('shows screw slider when screw is toggled on and Customize clicked', () => {
      render(<ParameterPanel />);

      const screwToggle = screen.getByRole('switch', { name: 'Screw holes' });
      fireEvent.click(screwToggle);

      // Click "Customize" for screw settings
      const customizeBtns = screen.getAllByText('Customize');
      fireEvent.click(customizeBtns[0]);

      expect(screen.getByRole('slider', { name: 'Screw diameter' })).toBeInTheDocument();
    });

    it('magnet diameter slider keeps the clearance in the stored hole', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
        },
      });

      render(<ParameterPanel />);

      // Click Customize to reveal sliders
      const customizeBtn = screen.getAllByText('Customize')[0];
      fireEvent.click(customizeBtn);

      const diameterSlider = screen.getByRole('slider', { name: 'Magnet diameter' });
      fireEvent.change(diameterSlider, { target: { value: '8' } });

      expect(useDesignerStore.getState().params.base.magnetDiameter).toBe(8.5);
    });

    it('magnet depth slider updates magnetDepth', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
        },
      });

      render(<ParameterPanel />);

      // Click Customize to reveal sliders
      const customizeBtn = screen.getAllByText('Customize')[0];
      fireEvent.click(customizeBtn);

      const depthSlider = screen.getByRole('slider', { name: 'Magnet depth' });
      fireEvent.change(depthSlider, { target: { value: '3.0' } });

      expect(useDesignerStore.getState().params.base.magnetDepth).toBe(3.0);
    });

    it('screw diameter slider updates screwDiameter directly', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'screw' },
        },
      });

      render(<ParameterPanel />);

      // Click Customize to reveal sliders
      const customizeBtn = screen.getAllByText('Customize')[0];
      fireEvent.click(customizeBtn);

      const diameterSlider = screen.getByRole('slider', { name: 'Screw diameter' });
      fireEvent.change(diameterSlider, { target: { value: '4.0' } });

      expect(useDesignerStore.getState().params.base.screwDiameter).toBe(4.0);
    });
  });

  describe('walls section', () => {
    it('shows wall thickness slider (expanded by default)', () => {
      const { container } = render(<ParameterPanel />);

      const slider = container.querySelector('input[type="range"][aria-label*="Wall thickness"]');
      expect(slider).toBeInTheDocument();
    });

    it('wall thickness slider shows tick marks for options', () => {
      render(<ParameterPanel />);

      // Labelled stops are spaced to clear each other, so 6 stays unlabelled
      // next to the 8 end stop.
      expect(screen.getByLabelText('Select 0.4mm')).toBeInTheDocument();
      expect(screen.getByLabelText('Select 1.2mm')).toBeInTheDocument();
      expect(screen.getByLabelText('Select 8mm')).toBeInTheDocument();
      expect(screen.queryByLabelText('Select 6mm')).not.toBeInTheDocument();
    });

    it('clicking a tick mark updates the store', () => {
      render(<ParameterPanel />);

      fireEvent.click(screen.getByLabelText('Select 3.2mm'));

      expect(useDesignerStore.getState().params.wallThickness).toBe(3.2);
    });
  });

  describe('interior section', () => {
    it('renders compartment grid controls', async () => {
      render(<ParameterPanel />);

      await waitFor(() => {
        expect(screen.getByLabelText('Columns')).toBeInTheDocument();
        expect(screen.getByLabelText('Rows')).toBeInTheDocument();
      });
    });
  });
});
