import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { showAvailability } from '@/features/bin-designer/search/controlAvailability';
import { useDesignerStore } from '@/features/bin-designer/store';
import en from '@/i18n/locales/en';
import { LAYOUT_LABEL_TARGETS, findLabelTarget, labelTargetsFor } from './labelTargets';
import type { LabelTarget } from './labelTargets';

const LOCALES = path.resolve(__dirname, '../../i18n/locales');
const english = (key: string): readonly (string | undefined)[] => [en[key]];

describe('findLabelTarget', () => {
  const targets = labelTargetsFor('layout');

  it('finds the control that a label names in the layout editor', () => {
    expect(findLabelTarget('Half-grid mode', targets, english)).toEqual({
      surface: 'sidebar:grid-size',
      controlId: 'half-bin-mode',
    });
    expect(findLabelTarget('  layers ', targets, english)?.controlId).toBe('layers-panel');
    expect(findLabelTarget('Print bed', targets, english)?.controlId).toBe('print-bed-size');
  });

  it('names nothing for a label without a target, such as the cutout editor’s fit test', () => {
    expect(findLabelTarget('Print fit test', targets, english)).toBeNull();
    expect(findLabelTarget('', targets, english)).toBeNull();
  });

  it('finds the controls of the tool on screen, and only those', () => {
    const designer = labelTargetsFor('designer');
    expect(findLabelTarget('Bin dimensions', designer, english)).toEqual({
      surface: 'binDesigner:shape',
      controlId: 'bd-dimensions',
    });
    expect(findLabelTarget('Layers', designer, english)).toBeNull();
    expect(findLabelTarget('Bin dimensions', targets, english)).toBeNull();
    expect(
      findLabelTarget('Print bed size (baseplate)', labelTargetsFor('baseplate'), english)
    ).toEqual({ surface: 'baseplate:print-settings', controlId: 'bp-print-bed-size' });
  });

  it('names nothing when two targets share the text', () => {
    const two: LabelTarget[] = [
      { key: 'a', target: { surface: 's', controlId: 'one' } },
      { key: 'b', target: { surface: 's', controlId: 'two' } },
    ];
    expect(findLabelTarget('Same', two, () => ['Same'])).toBeNull();
  });

  it('uses only keys that exist, so a renamed key cannot leave a dead entry', () => {
    for (const key of Object.keys(LAYOUT_LABEL_TARGETS)) expect(en[key], key).toBeDefined();
  });

  // A label that two targets share in a locale would never show; this keeps
  // every mapped label unique in every language the app ships.
  it.each(['layout', 'designer', 'baseplate'] as const)(
    'gives each mapped label of the %s one target in every locale',
    (tool) => {
      const files = fs.readdirSync(LOCALES).filter((file) => file.endsWith('.json'));
      expect(files.length).toBeGreaterThan(10);
      const toolTargets = labelTargetsFor(tool);
      // Every control mounted, so that each label meets all the others.
      const hide = showAvailability({
        style: 'standard',
        hasText: true,
        splitOptionsShown: true,
        slideTrayEnabled: true,
        lidEnabled: true,
        scanAvailable: true,
        toolSetAvailable: true,
      });
      onTestFinished(hide);
      for (const file of files) {
        const strings = JSON.parse(fs.readFileSync(path.join(LOCALES, file), 'utf8')) as Record<
          string,
          string
        >;
        for (const { key } of toolTargets) {
          const text = strings[key] ?? en[key];
          if (text === undefined) continue;
          expect(
            findLabelTarget(text, toolTargets, (k) => [strings[k] ?? en[k]]),
            `${file}: ${key}`
          ).not.toBeNull();
        }
      }
    }
  );

  it('finds the designer settings that its search lists, by section and by option', () => {
    const designer = labelTargetsFor('designer');
    expect(findLabelTarget('Grid dividers', designer, english)).toEqual({
      surface: 'binDesigner',
      controlId: 'bd-interior',
    });
    expect(findLabelTarget('Half-grid mode', designer, english)?.controlId).toBe('bd-dimensions');
  });

  it('reads a closed designer from its stored design, so no link names a control that it lacks', () => {
    const designer = labelTargetsFor('designer');
    const withLid = (enabled: boolean): void =>
      useDesignerStore.setState((state) => ({
        params: { ...state.params, lid: { ...state.params.lid, enabled } },
      }));
    withLid(false);
    expect(findLabelTarget('Lid text', designer, english)).toBeNull();
    withLid(true);
    expect(findLabelTarget('Lid text', designer, english)?.controlId).toBe('bd-lid-text');
    withLid(false);
  });

  it('names no setting of a bin while a closed designer holds another kind of item', () => {
    const designer = labelTargetsFor('designer');
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(findLabelTarget('Grid dividers', designer, english)).toBeNull();
    useDesignerStore.setState({ itemKind: 'bin' });
    expect(findLabelTarget('Grid dividers', designer, english)?.controlId).toBe('bd-interior');
  });

  describe('with the designer panel on screen', () => {
    let hide = (): void => undefined;
    afterEach(() => hide());
    const panel = (hasText: boolean): void => {
      hide = showAvailability({
        style: 'standard',
        hasText,
        splitOptionsShown: false,
        slideTrayEnabled: false,
        lidEnabled: false,
        scanAvailable: false,
        toolSetAvailable: false,
      });
    };

    it('names no control that the panel does not mount, as its search does', () => {
      const designer = labelTargetsFor('designer');
      panel(false);
      expect(findLabelTarget('Shared look', designer, english)).toBeNull();
      expect(findLabelTarget('Lid text', designer, english)).toBeNull();
      hide();
      panel(true);
      expect(findLabelTarget('Shared look', designer, english)?.controlId).toBe('bd-type');
    });
  });

  it('keeps the finer target when a help entry and the search name one label', () => {
    expect(findLabelTarget('Lid grip', labelTargetsFor('designer'), english)?.controlId).toBe(
      'bd-lid-grip'
    );
  });
});
