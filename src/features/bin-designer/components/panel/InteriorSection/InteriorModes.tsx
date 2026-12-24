/**
 * The editor each interior mode opens. Its name and icon live in
 * `interiorModeMeta`.
 *
 * Keyed by {@link InteriorCard}, not `BinStyle`: Bento and Grid Dividers are
 * two authoring surfaces over the same `standard` style.
 */

import { Button } from '@/design-system';
import { ScanToolIcon, WrenchIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { Hint } from '../shared';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useCutEditorOpens } from './useCutEditorOpens';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { cutoutsLock } from '@/features/bin-designer/utils/controlLocks';
import { getDrawnCompartmentIds } from '@/features/bin-designer/utils/bentoDraw';
import { CompartmentEditor, CompartmentExactSizes } from '../../CompartmentEditor';
import { SlotConfigurator } from '../../SlotConfigurator/SlotConfigurator';
import { WorkspaceLaunchButton } from './WorkspaceLaunchButton';
import { RaisedShapesLauncher } from './RaisedShapesLauncher';
import { FeatureTip } from '../../FeatureTip';
import { BentoMiniPreview } from './BentoMiniPreview';
import { BentoIcon } from './icons';
import type { InteriorCard } from '../../../types';
import { startScan, startToolSet } from '../../../utils/startScan';
import { ToolThicknessPrompt } from '../CutoutsSection/ToolThicknessPrompt';
import { PhoneToolList } from '../../PhoneToolList';
import { SCAN_TOOL_TARGET, TOOL_SET_TARGET } from '../../../search/controlAvailability';
import { ExperimentalBadge } from '@/shared/components/ExperimentalBadge/ExperimentalBadge';

function BentoModeContent() {
  const setBentoWorkspaceOpen = useDesignerStore((s) => s.setBentoWorkspaceOpen);
  const compartments = useDesignerStore((s) => s.params.compartments);
  const width = useDesignerStore((s) => s.params.width);
  const depth = useDesignerStore((s) => s.params.depth);
  const { isDesktop } = useResponsive();
  const t = useTranslation();
  // Drawn compartments only — counting background pockets said "36
  // compartments" about an untouched bin.
  const drawnCount = getDrawnCompartmentIds(compartments).size;

  // The workspace needs room the panel does not have, so off desktop the card
  // expands to the same compartment editor Grid Dividers uses. A launcher that
  // opened nothing would be worse than no launcher: DesignerMainContent only
  // renders the workspace on desktop. Say so — swapping in a different editor
  // without a word reads as "Bento is just a worse grid".
  if (!isDesktop) {
    return (
      <div className="space-y-3">
        <div className="rounded-md bg-surface/60 px-2 py-1.5">
          <Hint info={t('binDesigner.bento.smallScreenNoteDetail')}>
            {t('binDesigner.bento.smallScreenNote')}
          </Hint>
        </div>
        <CompartmentEditor />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <BentoMiniPreview compartments={compartments} aspectRatio={depth > 0 ? width / depth : 1} />
      <WorkspaceLaunchButton
        illustration={<BentoIcon size={24} className="text-accent/70" />}
        title={t('binDesigner.openBentoWorkspace')}
        subtitle={t('binDesigner.openBentoWorkspaceSubtitle')}
        onClick={() => setBentoWorkspaceOpen(true)}
      />
      <p className="px-1 text-micro text-content-tertiary">
        {t('binDesigner.bento.summary', {
          cols: compartments.cols,
          rows: compartments.rows,
          count: drawnCount,
        })}
      </p>
    </div>
  );
}

function SolidModeContent() {
  const { setCutoutEditorOpen, params } = useDesignerStore(
    useShallow((s) => ({
      setCutoutEditorOpen: s.setCutoutEditorOpen,
      params: s.params,
    }))
  );
  const cutEditorOpens = useCutEditorOpens();
  const { isDesktop } = useResponsive();
  const t = useTranslation();

  // Asking the engine rather than reading `base.lightweight` directly. Three
  // separate rules can withhold cutouts, and the lightweight one fires in its
  // interior mode only, because the underside relief leaves the floor intact
  // for a cutout to cut into.
  const lock = cutoutsLock(params, t);
  if (lock !== undefined) {
    return (
      <div className="w-full rounded-lg border border-stroke-subtle bg-surface/40 p-3 text-left opacity-70">
        <span className="text-xs font-semibold text-content-secondary">
          {t('binDesigner.editCutouts')}
        </span>
        <p className="mt-0.5 text-micro leading-relaxed text-content-tertiary">{lock}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <WorkspaceLaunchButton
        illustration={
          /* Mini illustration: top-view of a bin with cutout shapes */
          <svg
            className="w-6 h-6 text-accent/70"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M8 10 h3 v4 h-3 z" fill="currentColor" opacity="0.4" stroke="none" />
            <circle cx="16" cy="12" r="2.5" fill="currentColor" opacity="0.4" stroke="none" />
          </svg>
        }
        title={t('binDesigner.editCutouts')}
        subtitle={t('binDesigner.editCutoutsSubtitle')}
        onClick={() => setCutoutEditorOpen(true)}
        tip={
          cutEditorOpens ? (
            <FeatureTip tip="cutEditor" feature={t('binDesigner.editCutouts')} />
          ) : undefined
        }
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        fullWidth
        leftIcon={<ScanToolIcon size="xs" />}
        onClick={() => startScan('card', { phone: !isDesktop })}
        data-help-target={SCAN_TOOL_TARGET}
      >
        {t('binDesigner.cutouts.scanImport.title')}
      </Button>
      {isDesktop && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          fullWidth
          leftIcon={<WrenchIcon size="xs" />}
          onClick={startToolSet}
          data-help-target={TOOL_SET_TARGET}
        >
          {t('binDesigner.toolSets.addTitle')}
          <ExperimentalBadge />
        </Button>
      )}
      {/* The editor asks how thick a scanned tool is; off desktop it isn't
          there, so the panel asks instead. */}
      {!isDesktop && <ToolThicknessPrompt placement="panel" />}
      {!isDesktop && <PhoneToolList />}
    </div>
  );
}

export function InteriorModeContent({ card }: { card: InteriorCard }) {
  switch (card) {
    // One tree for both: a typed size can switch the card to Bento, and the
    // field that has the focus must stay mounted.
    case 'standard':
    case 'bento':
      return (
        <div className="space-y-3">
          {card === 'bento' ? <BentoModeContent /> : <CompartmentEditor />}
          <CompartmentExactSizes />
          <RaisedShapesLauncher />
        </div>
      );
    case 'slotted':
      return <SlotConfigurator />;
    case 'solid':
      return <SolidModeContent />;
  }
}
