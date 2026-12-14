import type { ReactElement } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { BaseplatePanel } from '@/features/baseplate/components/BaseplatePanel/BaseplatePanel';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import { SingleCutoutInspector } from '@/features/bin-designer/components/CutoutWorkspace/SingleCutoutInspector';
import { ParameterPanel } from '@/features/bin-designer/components/ParameterPanel/ParameterPanel';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import { LocaleProvider } from '@/i18n';
import { _resetActiveTranslations } from '@/i18n/context';
import en from '@/i18n/locales/en';
import de from '@/i18n/locales/de.json';
import { Sidebar } from '@/shell/Sidebar';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { findShownControl } from './shownControl';

// The real translator, so that each panel renders in the locale under test.
vi.unmock('@/i18n');

/**
 * The labels that Ask AI answers name most, by the i18n key of their text,
 * for the controls that each panel shows. A control in a dialog has no chip.
 */
const TOP_LABELS: Readonly<Record<string, readonly string[]>> = {
  designer: [
    'binDesigner.group.shape',
    'binDesigner.group.interior',
    'assembledHeight.stackingLip',
    'binDesigner.interior.standard.title',
    'binDesigner.interior.solid.title',
    'common.height',
    'common.width',
    'common.depth',
    'binDesigner.halfBinMode',
    'binDesigner.group.base',
    'binDesigner.dimensions',
    'binDesigner.wallCutouts',
    'binDesigner.group.top',
  ],
  pocket: ['binDesigner.cutouts.clearance', 'binDesigner.cutouts.cutDepth'],
  baseplate: [
    'baseplate.sectionDimensions',
    'baseplate.padding',
    'baseplate.syncWithLayout',
    'baseplate.connectors.label',
    'baseplate.connectorSample.button',
    'baseplate.connectorFit.label',
    'common.physicalUnits',
  ],
  layout: [
    'common.physicalUnits',
    'sidebar.printBed',
    'sidebar.halfBinMode',
    'sidebar.gridSize',
    'common.categories',
  ],
};

function splitPlateWithConnectors(): void {
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, connectorNubs: true };
  useLayoutStore.setState({ layout: createTestLayout({ baseplateParams: stored }) });
  const params = buildFullParams(stored, 12, 12, 42, 'end', 'end');
  useBaseplatePageStore.setState({ tiling: computeBaseplateTiling(params, 180, 180) });
}

const PANELS: Readonly<Record<string, () => ReactElement>> = {
  designer: () => <ParameterPanel />,
  pocket: () => (
    <SingleCutoutInspector
      cutout={{
        id: 'c1',
        shape: 'circle',
        x: 20,
        y: 20,
        width: 20,
        depth: 20,
        cutDepth: 5,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
      }}
      preview={new Map()}
      binWidth={84}
      binDepth={84}
      maxCutDepth={20}
      onUpdate={vi.fn()}
      disabled={false}
    />
  ),
  baseplate: () => {
    splitPlateWithConnectors();
    return <BaseplatePanel />;
  },
  layout: () => <Sidebar />,
};

const LOCALES = {
  en: en as Readonly<Record<string, string>>,
  de: de as Readonly<Record<string, string>>,
};

beforeEach(() => {
  localStorage.clear();
  resetAllStores();
  useLayoutStore.setState({ layout: createTestLayout() });
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS }, ui: { ...DEFAULT_UI_STATE } });
});

afterEach(() => {
  cleanup();
  _resetActiveTranslations();
});

describe.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
  'Show this control in %s',
  (locale) => {
    const strings = LOCALES[locale];

    it.each(Object.keys(TOP_LABELS))('finds the most named labels of the %s', async (panel) => {
      const keys = TOP_LABELS[panel] ?? [];
      const draw = PANELS[panel];
      if (!draw) throw new Error(`no panel for ${panel}`);
      render(<LocaleProvider initialLocale={locale}>{draw()}</LocaleProvider>);

      const missing = (): string[] =>
        keys.filter((key) => {
          const text = strings[key];
          return text === undefined || findShownControl(text) === null;
        });
      // The panel renders before its locale file loads, and the first load is
      // slow in a cold test run.
      await waitFor(() => expect(missing()).toEqual([]), { timeout: 15_000 });
    });
  }
);
