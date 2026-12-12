import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TextLinksSection } from './TextLinksSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/features/bin-designer/settingsManifest', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jumpToDesignerControl: vi.fn(),
}));

const cut = (over: Partial<Cutout>): Cutout => ({
  id: 'c1',
  shape: 'circle',
  x: 10,
  y: 10,
  width: 20,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 2,
  label: '',
  groupId: null,
  locked: false,
  hidden: false,
  ...over,
});

const fourTabs: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  compartments: {
    ...DEFAULT_BIN_PARAMS.compartments,
    cols: 2,
    rows: 2,
    cells: [0, 1, 2, 3],
    compartmentTexts: ['Bolts', '', 'Nuts', ''],
  },
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
};

function setParams(params: BinParams): void {
  useDesignerStore.setState({ params });
}

describe('TextLinksSection', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(jumpToDesignerControl).mockClear();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders nothing for a bin with no label tabs and no engraved cutout', () => {
    const { container } = render(<TextLinksSection />);
    expect(container.firstChild).toBeNull();
  });

  it('shows a label tab row with the filled count', async () => {
    setParams(fourTabs);
    render(<TextLinksSection />);
    const row = screen.getByRole('button', { name: 'Label tabs, 2 of 4 filled' });
    expect(row.textContent).toContain('2 of 4 filled');

    await userEvent.click(row);
    expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-label-tabs');
  });

  it('hides the label tab row when label tabs are off', () => {
    setParams({ ...fourTabs, label: { ...fourTabs.label, enabled: false } });
    render(<TextLinksSection />);
    expect(screen.queryByRole('button', { name: /Label tabs/ })).toBeNull();
  });

  it('counts row captions when the tabs span rows', () => {
    setParams({
      ...fourTabs,
      label: { ...fourTabs.label, span: true, rowTexts: ['Top'] },
    });
    render(<TextLinksSection />);
    expect(screen.getByRole('button', { name: 'Label tabs, 1 of 2 filled' })).not.toBeNull();
  });

  it('shows a cutout row with the engraved label count that opens Interior', async () => {
    setParams({
      ...DEFAULT_BIN_PARAMS,
      cutouts: [
        cut({ id: 'a', shape: 'text', label: 'M3' }),
        cut({ id: 'b', engraveLabel: true, label: 'M4' }),
        cut({ id: 'c', engraveLabel: false, label: 'pocket' }),
      ],
    });
    render(<TextLinksSection />);
    const row = screen.getByRole('button', { name: 'Cutout labels, 2 engraved' });

    await userEvent.click(row);
    expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-interior');
  });

  it('hides the cutout row when no cutout engraves a label', () => {
    setParams({
      ...fourTabs,
      cutouts: [cut({ id: 'c', engraveLabel: false, label: 'pocket' })],
    });
    render(<TextLinksSection />);
    expect(screen.queryByRole('button', { name: /Cutout labels/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Label tabs/ })).not.toBeNull();
  });
});
