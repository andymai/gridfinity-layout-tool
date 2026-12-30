import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FloorTextSection } from './FloorTextSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resolveFloorTextStyle } from '@/features/bin-designer/types';
import { errorPayload } from '@/features/bin-designer/utils/generationPayload';
import en from '@/i18n/locales/en';

describe('FloorTextSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'Screws' } },
      ui: { ...DEFAULT_UI_STATE },
      generation: { ...useDesignerStore.getInitialState().generation },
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

  const followsBin = () =>
    screen.getByRole('switch', { name: 'Linked bins print their layout labels' });

  it('lets the text follow the bin, and says what a bin with no label prints', () => {
    render(<FloorTextSection />);
    expect(followsBin()).not.toBeChecked();
    expect(
      screen.queryByText(
        'Bins placed with this design print their label from the layout, or the text above if none.'
      )
    ).toBeNull();
    fireEvent.click(followsBin());
    expect(useDesignerStore.getState().params.surfaceText).toEqual({
      floorText: 'Screws',
      floorTextFromBin: true,
    });
    expect(
      screen.getByText(
        'Bins placed with this design print their label from the layout, or the text above if none.'
      )
    ).toBeVisible();
  });

  it('stays open with no text of its own, and one click turns both off', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { floorTextFromBin: true } },
    });
    render(<FloorTextSection />);
    expect(followsBin()).toBeChecked();
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Finish and position' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Floor text' }));
    expect(useDesignerStore.getState().params.surfaceText).toBeUndefined();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says that the text finds no room on this floor, as long as there is a text', () => {
    const line = 'No room on the floor for this text. The bin prints without it.';
    render(<FloorTextSection />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    const { generation } = useDesignerStore.getState();
    const mesh = { ...errorPayload(''), error: null, floorTextOmitted: true as const };
    act(() => useDesignerStore.setState({ generation: { ...generation, mesh } }));
    expect(screen.getByRole('status')).toHaveTextContent(line);

    act(() =>
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, surfaceText: { floorTextFromBin: true } },
      })
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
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
