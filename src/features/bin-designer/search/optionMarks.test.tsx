import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { BaseSection, TopRimSection } from '@/features/bin-designer/components/panel/BaseSection';
import { DimensionsSection } from '@/features/bin-designer/components/panel/DimensionsSection';
import { SplitOptionsSection } from '@/features/bin-designer/components/panel/SplitOptionsSection';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import en from '@/i18n/locales/en';
import { helpTargetSelector } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { DESIGNER_OPTION_RECORDS } from './designerControlRegistry';

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, width: 12 },
    ui: { ...DEFAULT_UI_STATE },
  });
});

describe('a search result for one switch', () => {
  it.each([
    ['opt-magnets', BaseSection],
    ['opt-screws', BaseSection],
    ['opt-detachable-feet', BaseSection],
    ['opt-stacking-lip', TopRimSection],
    ['opt-half-grid', DimensionsSection],
    ['opt-wall-connectors', SplitOptionsSection],
  ] as const)('%s points at its own row', (id, Section) => {
    const record = DESIGNER_OPTION_RECORDS.find((option) => option.id === id);
    const { container } = render(<Section />);
    const row = container.querySelector(helpTargetSelector(record?.target ?? 'none'));
    const switches = [...(row?.querySelectorAll('[role="switch"]') ?? [])];
    expect(switches).toHaveLength(1);
    expect(row?.textContent).toContain(en[record?.labelKey ?? '']);
  });
});
