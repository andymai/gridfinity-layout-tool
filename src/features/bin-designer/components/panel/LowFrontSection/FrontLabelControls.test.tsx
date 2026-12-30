import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import type { LowFrontConfig } from '@/features/bin-designer/types/lowFront';
import { FrontLabelControls } from './FrontLabelControls';

const t = (key: string, vars?: Record<string, string | number>): string =>
  vars ? `${key} ${Object.values(vars).join(' ')}` : key;
vi.mock('@/i18n', () => ({ useTranslation: () => t }));
vi.mock('../LabelTabsSection/LabelPlatesControls', () => ({
  LabelPlatesControls: () => <div data-testid="plate-list" />,
}));

const LOW: LowFrontConfig = { side: 'front', heightMm: 13, angleDeg: 45 };

function setParams(front: Partial<LowFrontConfig> = {}, over: Partial<BinParams> = {}): void {
  useDesignerStore.setState((s) => ({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 3,
      height: 6,
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        cells: [0, 1],
        compartmentTexts: ['M3', 'M4'],
      },
      lowFront: { ...LOW, ...front },
      ...over,
    },
    generation: { ...s.generation, mesh: null },
  }));
}

const front = (): LowFrontConfig | undefined => useDesignerStore.getState().params.lowFront;
const texts = (): string[] | undefined =>
  useDesignerStore.getState().params.compartments.compartmentTexts;
const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: 'binDesigner.lowFront.label.title' });
const type = (field: HTMLElement, value: string): void => {
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};

beforeEach(() => setParams());

describe('FrontLabelControls', () => {
  it('starts with one wide plate and raises a front that is too short, in one undo step', () => {
    setParams({ heightMm: 5 });
    render(<FrontLabelControls />);
    fireEvent.click(toggle());
    expect(front()).toEqual({ ...LOW, heightMm: 12, label: { plates: 'wide' } });
    useDesignerStore.getState().undo();
    expect(front()).toEqual({ ...LOW, heightMm: 5 });
  });

  it('leaves no label key behind when it turns off', () => {
    setParams({ label: { plates: 'wide', text: 'Screws' } });
    render(<FrontLabelControls />);
    fireEvent.click(toggle());
    expect(front()).toEqual(LOW);
    expect(front()).not.toHaveProperty('label');
  });

  it('fills the wide plate from the first compartment, and keeps a typed text', () => {
    setParams({ label: { plates: 'wide' } });
    render(<FrontLabelControls />);
    const field = screen.getByRole('textbox', { name: 'binDesigner.lowFront.label.title' });
    expect(field).toHaveValue('M3');
    type(field, 'Metric screws');
    expect(front()?.label).toEqual({ plates: 'wide', text: 'Metric screws' });
    expect(texts()).toEqual(['M3', 'M4']);
    type(field, '');
    expect(front()?.label).toEqual({ plates: 'wide', text: '' });
    type(field, 'M3');
    expect(front()?.label).toEqual({ plates: 'wide' });
  });

  it('edits the compartment labels for a plate on each cell, without label tabs', () => {
    setParams({ label: { plates: 'cells' } });
    render(<FrontLabelControls />);
    type(screen.getByRole('textbox', { name: 'binDesigner.tabEngravedTextAriaLabel 2' }), 'M5');
    expect(texts()).toEqual(['M3', 'M5']);
    expect(useDesignerStore.getState().params.label.enabled).toBe(false);
  });

  it('keeps the wide text while the plates change', () => {
    setParams({ label: { plates: 'wide', text: 'Screws' } });
    render(<FrontLabelControls />);
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.lowFront.label.cells' }));
    expect(front()?.label).toEqual({ plates: 'cells', text: 'Screws' });
  });

  it('says when a text does not fit its plate', () => {
    setParams({ label: { plates: 'cells' } });
    useDesignerStore.setState((s) => ({
      generation: {
        ...s.generation,
        mesh: { labelTextOverflow: [{ scope: 'lowFront', index: 1 }] } as never,
      },
    }));
    render(<FrontLabelControls />);
    const field = screen.getByRole('textbox', { name: /AriaLabel 2$/ });
    expect(field).toHaveAccessibleDescription('binDesigner.labelTextTooLong');
    expect(screen.getAllByText('binDesigner.labelTextTooLong')).toHaveLength(1);
  });

  it('locks with the reason in a bin that is too low, and stays switchable when it is on', () => {
    setParams({}, { height: 2 });
    const { unmount } = render(<FrontLabelControls />);
    expect(toggle()).toBeDisabled();
    unmount();
    setParams({ label: { plates: 'wide' } }, { height: 2 });
    render(<FrontLabelControls />);
    expect(toggle()).toBeEnabled();
    expect(screen.getByText('binDesigner.settingsSync.tooShort')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('leaves the plate list to the label tabs while they hold plates too', () => {
    setParams({ label: { plates: 'wide' } });
    const { unmount } = render(<FrontLabelControls />);
    expect(screen.getByTestId('plate-list')).toBeInTheDocument();
    unmount();
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' as const };
    setParams({ label: { plates: 'wide' } }, { label });
    render(<FrontLabelControls />);
    expect(screen.queryByTestId('plate-list')).toBeNull();
  });
});
