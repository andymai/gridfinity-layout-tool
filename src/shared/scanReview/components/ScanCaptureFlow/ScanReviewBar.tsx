import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { outlineKey } from '../../outlineKey';
import { toolSize } from '../../scanFlow';
import { reviewedScan } from '../../reviewedScan';
import { AskAiScanButton } from '../AskAiScanButton';
import { ToolLengthField } from '../ToolLengthField';
import { CardStatusIcon } from './ScanCaptureGuide';

interface ScanReviewBarProps {
  readonly scene: SceneTrace;
  /** The tools on screen, largest first. */
  readonly shown: readonly SceneShape[];
  /** The details panel is open. */
  readonly open: boolean;
  /** The id of the details panel, for the button that opens it. */
  readonly detailsId: string;
  readonly onToggle: () => void;
  /** Sizes the scan from the length the reader knows for its largest tool, in millimetres. */
  readonly onSetLength: (lengthMm: number) => void;
  /** Marks the tool the length question is about on the photo. */
  readonly onAskedTool?: (asking: boolean) => void;
  readonly onUndo?: () => void;
  /** The way to Ask AI with the scan on screen: the canvas of its photo, and what closes the scan after. */
  readonly askAi?: { readonly canvas: HTMLCanvasElement; readonly onAsked: () => void };
  /** A redraw or an upload is under way. */
  readonly disabled?: boolean;
}

/**
 * The line under the scan's photo: the size of the scan, or the one length
 * that gives it a size, with the way to the details.
 */
export function ScanReviewBar({
  scene,
  shown,
  open,
  detailsId,
  onToggle,
  onSetLength,
  onAskedTool,
  onUndo,
  askAi,
  disabled = false,
}: ScanReviewBarProps) {
  const t = useTranslation();
  const { readoutValue, symbol } = useMeasureUnit();
  const sized = scene.units === 'mm';
  const first = shown.at(0);
  const measured = sized && first ? toolSize(first.outputPoints) : null;

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-stroke-subtle px-4 py-2.5">
      {!sized && first && (
        <div
          className="flex items-start gap-2.5 rounded-lg border border-warning bg-warning-muted px-3 py-2"
          onFocus={() => onAskedTool?.(true)}
          onBlur={() => onAskedTool?.(false)}
        >
          <CardStatusIcon ok={false} />
          <ToolLengthField
            // Another trace can put another tool first. A length typed for the old one must not size it.
            key={outlineKey(first.imagePoints)}
            index={1}
            currentMm={null}
            label={t(shown.length > 1 ? 'scan.review.lengthAsk' : 'scan.review.lengthAskOne', {
              index: 1,
              unit: symbol,
            })}
            autoFocus={false}
            disabled={disabled}
            onSet={(mm) => {
              // The field goes with the answer, so no blur tells the photo to let the tool go.
              onAskedTool?.(false);
              onSetLength(mm);
            }}
          />
        </div>
      )}
      <div className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
          {measured && !open && (
            <>
              <CardStatusIcon ok />
              <span className="truncate font-medium text-content">
                {shown.length > 1
                  ? t('scan.review.toolsFound', { count: shown.length })
                  : t('binDesigner.cutouts.scanImport.resultSize', {
                      width: readoutValue(measured.long),
                      depth: readoutValue(measured.short),
                      unit: symbol,
                    })}
              </span>
            </>
          )}
          {!sized && !open && shown.length > 1 && (
            <span className="truncate text-content-secondary">
              {t('scan.review.toolsFound', { count: shown.length })}
            </span>
          )}
        </span>
        {onUndo && (
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onUndo}>
            {t('scan.review.undo')}
          </Button>
        )}
        {askAi && first && (
          <AskAiScanButton
            size="sm"
            disabled={disabled || !sized}
            scan={() => reviewedScan(askAi.canvas, scene, shown)}
            onAsked={askAi.onAsked}
          />
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={onToggle}
        >
          {t('scan.review.details')}
          <svg
            aria-hidden
            className={`h-3.5 w-3.5 transition-transform ${open ? '' : 'rotate-180'}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 15l6-6 6 6" />
          </svg>
        </Button>
      </div>
    </div>
  );
}
