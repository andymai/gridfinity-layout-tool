import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TopRimSection } from './TopRimSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import en from '@/i18n/locales/en';

describe('TopRimSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('heads the stacking lip, lip tip and lip notches with Top rim', () => {
    render(<TopRimSection />);

    expect(screen.getByText('Top rim')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Stacking lip' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Lip peak' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Lip notches' })).toBeInTheDocument();
  });

  it('plays a clip of the stacking lip, with its explanation under it', async () => {
    const user = userEvent.setup();
    render(<TopRimSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Stacking lip' }));
    expect(screen.getByText(en['binDesigner.featureTip.stackingLip'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.base.stackingLip.hint'])).toBeInTheDocument();
  });

  it('plays a clip of the lip notches, with their explanation under it', async () => {
    const user = userEvent.setup();
    render(<TopRimSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Lip notches' }));
    expect(screen.getByText(en['binDesigner.featureTip.lipNotches'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.base.lipNotchesDetail'])).toBeInTheDocument();
  });

  it('offers plain-rim rounding, stores its toggle, and limits radius for thinner walls', async () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        wallThickness: 2,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false, rimFilletRadius: 0.8 },
      },
    });
    const user = userEvent.setup();
    render(<TopRimSection />);
    const toggle = screen.getByRole('switch', { name: 'Round top rim' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(useDesignerStore.getState().params.base.rimFillet).toBe(true);
    expect(screen.getByRole('slider', { name: 'Rim fillet radius' })).toHaveAttribute(
      'aria-valuenow',
      '0.8'
    );
    act(() => useDesignerStore.setState((s) => ({ params: { ...s.params, wallThickness: 1.2 } })));
    expect(screen.getByRole('slider', { name: 'Rim fillet radius' })).toHaveAttribute(
      'aria-valuemax',
      '0.59'
    );
    await user.click(toggle);
    expect(useDesignerStore.getState().params.base.rimFillet).toBe(false);
    expect(useDesignerStore.getState().params.base.rimFilletRadius).toBe(0.8);
  });

  describe('lip notches', () => {
    const sized = (over: Partial<typeof DEFAULT_BIN_PARAMS> = {}) => {
      act(() => {
        useDesignerStore.setState({
          params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, ...over },
        });
      });
    };

    it('stores the toggle on, and nothing at all once off again', async () => {
      const user = userEvent.setup();
      render(<TopRimSection />);
      sized();
      const toggle = screen.getByRole('switch', { name: 'Lip notches' });
      await user.click(toggle);
      expect(useDesignerStore.getState().params.base.lipNotches).toBe(true);
      await user.click(toggle);
      expect('lipNotches' in useDesignerStore.getState().params.base).toBe(false);
    });

    it('says why it is off on a lidded bin', () => {
      render(<TopRimSection />);
      sized({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
      expect(screen.getByRole('switch', { name: 'Lip notches' })).toBeDisabled();
      expect(screen.getByText(/Not available with a lid/)).toBeInTheDocument();
    });

    it('is not offered without a lip', () => {
      render(<TopRimSection />);
      sized({ base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } });
      expect(screen.queryByRole('switch', { name: 'Lip notches' })).not.toBeInTheDocument();
    });
  });
});
