import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { LabelTabShapeControls } from './LabelTabShapeControls';
import { useLabelTabsSection } from './useLabelTabsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';

function Harness() {
  const { state, handlers, t } = useLabelTabsSection();
  return (
    <LabelTabShapeControls
      state={state}
      handlers={handlers}
      t={t}
      title="Tab shape & size"
      summary=""
      expanded
      onExpandedChange={() => {}}
    />
  );
}

describe('LabelTabShapeControls', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
      },
      ui: { ...DEFAULT_UI_STATE },
      history: { past: [], future: [] },
    });
  });

  it('offers the support styles and writes the chosen one to the design', () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Support' });
    const before = useDesignerStore.getState();
    fireEvent.click(within(group).getByRole('radio', { name: 'Solid' }));

    const after = useDesignerStore.getState();
    expect(after.params.label).toEqual({ ...before.params.label, support: 'solid' });
    expect(after.history.past).toHaveLength(before.history.past.length + 1);
    expect(after.generation.epoch).toBe(before.generation.epoch + 1);
  });

  it('writes nothing for a click on the support style that is already on', () => {
    // An edit and its undo, so that a stray write would clear the redo.
    useDesignerStore.getState().updateLabel({ depth: 20 });
    useDesignerStore.getState().undo();
    render(<Harness />);
    const before = useDesignerStore.getState();
    expect(before.history.future).toHaveLength(1);

    fireEvent.click(screen.getByRole('radio', { name: 'Bracket', checked: true }));

    const after = useDesignerStore.getState();
    expect(after.history).toEqual(before.history);
    expect(after.generation.epoch).toBe(before.generation.epoch);
    expect(after.params).toBe(before.params);
  });
});
