import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { useTranslation } from '@/i18n';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import {
  CardSizeEditor,
  PaperSizeSwitch,
  ScanToolList,
  TraceExportMenu,
  type CardSizeMm,
  type PaperChoice,
} from '../..';
import type { CleanedTool } from '../../scanFlow';
import { ReviewHint } from './ScanCaptureGuide';
import { ScanScaleStatus } from './ScanScaleStatus';

interface ScanReviewDetailsProps {
  readonly id: string;
  readonly scene: SceneTrace;
  /** The tools on screen, largest first. */
  readonly shown: readonly SceneShape[];
  /** A redraw or an upload is under way. */
  readonly disabled: boolean;
  readonly exportDisabled: boolean;
  readonly canRefine: boolean;
  readonly cardSteep: boolean;
  readonly cardSize: CardSizeMm;
  /** The sheet choice to show; null when no sheet sizes the scan. */
  readonly paper: PaperChoice | null;
  readonly holesFound: boolean;
  readonly keepHoles: boolean;
  /** The tools to save on the phone; null until the scan has a size. */
  readonly exportTools: readonly CleanedTool[] | null;
  readonly pointed: number | null;
  readonly onPoint: (index: number | null) => void;
  readonly onNotCard: () => void;
  readonly onSetLength: (index: number, lengthMm: number) => void;
  readonly onCardSize: (size: CardSizeMm) => void;
  readonly onPaper: (choice: PaperChoice) => void;
  readonly onKeepHoles: (keep: boolean) => void;
  readonly onRemove: (index: number) => void;
}

/** The review's folded part: what sized the scan, its settings, the tool list and Download. */
export function ScanReviewDetails({
  id,
  scene,
  shown,
  disabled,
  exportDisabled,
  canRefine,
  cardSteep,
  cardSize,
  paper,
  holesFound,
  keepHoles,
  exportTools,
  pointed,
  onPoint,
  onNotCard,
  onSetLength,
  onCardSize,
  onPaper,
  onKeepHoles,
  onRemove,
}: ScanReviewDetailsProps) {
  const t = useTranslation();
  return (
    <section
      id={id}
      aria-label={t('scan.review.details')}
      className="flex max-h-[50dvh] min-h-[9rem] flex-col gap-3 overflow-y-auto border-t border-stroke-subtle px-5 py-3 [@media(max-height:560px)]:max-h-none [@media(max-height:560px)]:shrink-0"
    >
      <ScanScaleStatus
        scene={scene}
        shown={shown}
        cardSteep={cardSteep}
        onNotCard={disabled ? undefined : onNotCard}
        // Without a size, the field under the photo asks for the length.
        onSetLength={scene.units === 'mm' ? (mm) => onSetLength(0, mm) : undefined}
        disabled={disabled}
      />
      {scene.card && <CardSizeEditor size={cardSize} onChange={onCardSize} />}
      {paper && <PaperSizeSwitch value={paper} onChange={onPaper} />}
      {holesFound && (
        <FeatureToggle
          label={t('scan.review.keepHoles')}
          info={t('scan.review.keepHolesHint')}
          checked={keepHoles}
          onChange={() => onKeepHoles(!keepHoles)}
          disabled={disabled}
          variant="mobile"
        />
      )}
      {shown.length > 1 && (
        <ScanToolList
          shapes={shown}
          units={scene.units}
          disabled={disabled}
          onRemove={onRemove}
          pointed={pointed}
          onPoint={onPoint}
          onSetLength={onSetLength}
        />
      )}
      <ReviewHint t={t} canRefine={canRefine} many={shown.length > 1} />
      <TraceExportMenu
        tools={exportTools}
        source="phone"
        trigger="download"
        placement="top-start"
        fullWidth
        disabled={exportDisabled}
      />
    </section>
  );
}
