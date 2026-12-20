/**
 * Interior section: Card-based mode selector.
 *
 * Four vertically-stacked cards for Grid Dividers (uniform compartment grid),
 * Bento (compartments sized freely), Removable (divider slots), and Cutout
 * (custom shapes). Each card shows icon, title, description, and expands
 * inline with controls or a workspace launcher.
 */

import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { useCutEditorOpens } from './useCutEditorOpens';
import { interiorCardLock } from '@/features/bin-designer/utils/controlLocks';
import { Button } from '@/design-system';
import { ScanToolIcon, WrenchIcon } from '@/design-system/Icon';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { InteriorModeContent } from './InteriorModes';
import { INTERIOR_MODE_META } from './interiorModeMeta';
import { useInteriorSection } from './useInteriorSection';
import { ModeTiles } from '../shared';
import { FeatureTip } from '../../FeatureTip';
import { INTERIOR_CARDS } from '../../../types';
import type { InteriorCard } from '../../../types';
import { selectCanStartScan, startScan, startToolSet } from '../../../utils/startScan';
import { SCAN_TOOL_TARGET, TOOL_SET_TARGET } from '../../../search/controlAvailability';
import { ExperimentalBadge } from '@/shared/components/ExperimentalBadge/ExperimentalBadge';

export function InteriorSection() {
  const { state, handlers } = useInteriorSection();
  const t = useTranslation();
  const cutEditorOpens = useCutEditorOpens();
  const { isDesktop } = useResponsive();
  // Custom Cutouts carries its own scan button; every other mode gets this
  // link, which switches the interior on the way in.
  const scanPossible = useDesignerStore(selectCanStartScan);
  const offerScanLink = state.card !== 'solid' && scanPossible;
  const locks = useDesignerStore(
    useShallow((s) => INTERIOR_CARDS.map((card) => interiorCardLock(s.params, card, t)))
  );
  const disabledReason = (card: InteriorCard): string | undefined =>
    locks[INTERIOR_CARDS.indexOf(card)];

  const tip = (card: InteriorCard) => {
    if (card === 'standard') {
      return <FeatureTip tip="compartments" feature={t(INTERIOR_MODE_META[card].titleKey)} />;
    }
    // Scanning starts from the Cut Editor.
    if (card === 'solid' && cutEditorOpens) {
      return <FeatureTip tip="scanToPocket" feature={t('binDesigner.cutouts.scanImport.title')} />;
    }
    return undefined;
  };

  return (
    <ModeTiles
      ariaLabel={t('binDesigner.group.interior')}
      value={state.card}
      onChange={handlers.selectCard}
      columns={2}
      options={INTERIOR_CARDS.map((card) => ({
        value: card,
        icon: INTERIOR_MODE_META[card].icon,
        label: t(INTERIOR_MODE_META[card].titleKey),
        caption: t(INTERIOR_MODE_META[card].descriptionKey),
        disabledReason: disabledReason(card),
        tip: tip(card),
      }))}
      // A blocked mode greys out its own controls; scanning switches away from
      // it, so the link stays live.
      ungated={
        offerScanLink ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start text-accent"
              leftIcon={<ScanToolIcon size="xs" />}
              onClick={() => startScan('interior_link', { phone: !isDesktop })}
              data-help-target={SCAN_TOOL_TARGET}
            >
              {t('binDesigner.interior.scanLink')}
            </Button>
            {isDesktop && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start text-accent"
                leftIcon={<WrenchIcon size="xs" />}
                onClick={startToolSet}
                data-help-target={TOOL_SET_TARGET}
              >
                {t('binDesigner.toolSets.addTitle')}
                <ExperimentalBadge />
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      <InteriorModeContent card={state.card} />
    </ModeTiles>
  );
}
