import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FloorTextSection } from './FloorTextSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resolveFloorTextStyle } from '@/features/bin-designer/types';
import en from '@/i18n/locales/en';

describe('FloorTextSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'Screws' } },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('gives the switch and the text field different names', () => {
    render(<FloorTextSection />);
    expect(
      screen.getByRole('switch', { name: en['binDesigner.floor.text.heading'] })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: en['binDesigner.floor.text.fieldAria'] })
    ).toHaveValue('Screws');
  });

  it('opens with saved floor text and offers no through-cut', () => {
    render(<FloorTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    expect(screen.getByRole('radio', { name: 'Engrave' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Cut through' })).not.toBeInTheDocument();
  });

  it('plays a clip of floor text, with where it sits under it', async () => {
    const user = userEvent.setup();
    render(<FloorTextSection />);
    await user.click(screen.getByRole('button', { name: 'Watch a clip: Floor text' }));
    expect(screen.getByText(en['binDesigner.featureTip.floorText'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.floor.text.hint'])).toBeInTheDocument();
  });

  it('captions the position and rotation pickers', () => {
    render(<FloorTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    expect(screen.getByRole('radiogroup', { name: 'Floor text position' })).toBeInTheDocument();
    expect(screen.getByText('Position')).toBeVisible();
    expect(screen.getByText('Rotation')).toBeVisible();
  });

  it('writes the turn and drops the key again at 0°', () => {
    render(<FloorTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Finish and position' }));
    fireEvent.click(screen.getByRole('radio', { name: '90°' }));
    expect(useDesignerStore.getState().params.surfaceText).toEqual({
      floorText: 'Screws',
      floorTextRotation: 90,
    });
    fireEvent.click(screen.getByRole('radio', { name: '0°' }));
    expect(useDesignerStore.getState().params.surfaceText).toEqual({ floorText: 'Screws' });
  });

  it('is disabled on a slotted bin', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, style: 'slotted' } });
    render(<FloorTextSection />);
    expect(screen.getByText('Needs a standard bin with a closed floor.')).toBeInTheDocument();
  });

  it('shows shared style when the caption has no style of its own', () => {
    render(<FloorTextSection />);
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Text color:/ })).not.toBeInTheDocument();
  });

  it('names the resolved finish, so a stored through-cut reads as Engrave', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        surfaceText: { floorText: 'Screws', floorStyle: { mode: 'through-cut', anchor: 'top' } },
      },
    });
    render(<FloorTextSection />);
    expect(screen.getByRole('button', { name: 'Engrave, Top' })).toBeInTheDocument();
  });

  it('reset makes the caption follow the shared look', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        surfaceText: { floorText: 'Screws', floorStyle: { mode: 'emboss', anchor: 'top' } },
      },
    });
    render(<FloorTextSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Emboss, Top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

    const { params } = useDesignerStore.getState();
    expect(params.surfaceText).toEqual({ floorText: 'Screws' });
    expect(resolveFloorTextStyle(params.textDefaults, params.surfaceText).anchor).toBe(
      params.textDefaults.anchor
    );
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
  });
});
