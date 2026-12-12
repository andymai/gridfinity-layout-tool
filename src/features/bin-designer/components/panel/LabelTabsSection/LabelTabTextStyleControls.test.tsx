import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LabelTabTextStyleControls } from './LabelTabTextStyleControls';
import { useLabelTabsSection } from './useLabelTabsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';

vi.mock('@/features/bin-designer/settingsManifest', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jumpToDesignerControl: vi.fn(),
}));

function Harness() {
  const { state, handlers, t } = useLabelTabsSection();
  return (
    <LabelTabTextStyleControls
      state={state}
      handlers={handlers}
      t={t}
      title="Tab text"
      summary=""
      expanded
      onExpandedChange={() => {}}
    />
  );
}

describe('LabelTabTextStyleControls', () => {
  beforeEach(() => {
    vi.mocked(jumpToDesignerControl).mockClear();
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          compartmentTexts: ['Bolts', ''],
        },
        featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('shows Label size and the shared look link, and no other text style control', () => {
    render(<Harness />);
    expect(screen.getByText('Label size')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open shared look' })).toBeInTheDocument();

    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Text depth')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Text color/ })).not.toBeInTheDocument();
  });

  it('opens the Shared look section from the link', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open shared look' }));
    expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-type');
  });

  it('leaves the text style params untouched', () => {
    const before = useDesignerStore.getState().params;
    render(<Harness />);
    const after = useDesignerStore.getState().params;
    expect(after.textDefaults).toBe(before.textDefaults);
    expect(after.featureColors).toBe(before.featureColors);
  });
});
