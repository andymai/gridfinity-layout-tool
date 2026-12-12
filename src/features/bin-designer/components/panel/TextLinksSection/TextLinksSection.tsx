/**
 * Links from the Text group to text the user edits elsewhere: label tab
 * captions and engraved cutout labels. Each row appears only while its source
 * is on, so it never opens a place with nothing to edit.
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, ChevronDownIcon } from '@/design-system';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { PanelSection } from '@/shared/components/PanelSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { engravedCutoutLabelCount } from '@/features/bin-designer/utils/binText';
import { labelTabTextFill } from '@/features/bin-designer/utils/labelTabText';

interface TextLink {
  readonly id: string;
  readonly controlId: string;
  readonly name: string;
  readonly count: string;
}

export function TextLinksSection() {
  const t = useTranslation();
  const { params, labelTabsOn } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      // Interior renders Label tabs only for standard bins.
      labelTabsOn: s.params.label.enabled && s.params.style === 'standard',
    }))
  );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);

  const links = useMemo(() => {
    const rows: TextLink[] = [];
    if (labelTabsOn) {
      const { filled, total } = labelTabTextFill(params, nozzleSizeMm);
      rows.push({
        id: 'label-tabs',
        controlId: 'bd-label-tabs',
        name: t('binDesigner.labelTabs'),
        count: t('binDesigner.labelTextFilled', { filled, total }),
      });
    }
    const engraved = engravedCutoutLabelCount(params);
    if (engraved > 0) {
      rows.push({
        id: 'cutout-labels',
        controlId: 'bd-interior',
        name: t('binDesigner.textGroup.cutoutLabels'),
        count: t('binDesigner.textGroup.cutoutLabelCount', { count: engraved }),
      });
    }
    return rows;
  }, [labelTabsOn, params, nozzleSizeMm, t]);

  if (links.length === 0) return null;

  return (
    <PanelSection>
      <ul className="flex flex-col gap-1">
        {links.map((link) => (
          <li key={link.id}>
            <Button
              type="button"
              variant="ghost"
              size="md"
              fullWidth
              className="flex-wrap justify-between gap-x-3 gap-y-0.5 px-2 text-left"
              aria-label={t('binDesigner.textGroup.linkAria', {
                name: link.name,
                count: link.count,
              })}
              onClick={() => jumpToDesignerControl(link.controlId)}
            >
              <span className="whitespace-nowrap text-content">{link.name}</span>
              <span className="flex items-center gap-1 whitespace-nowrap text-xs font-normal tabular-nums text-content-tertiary">
                {link.count}
                <ChevronDownIcon size="xs" className="-rotate-90" />
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
