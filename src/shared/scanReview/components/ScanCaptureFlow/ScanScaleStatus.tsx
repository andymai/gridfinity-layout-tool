import { useState } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import type { Point, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { toolSize } from '../../scanFlow';
import { ToolLengthField } from '../ToolLengthField';
import { CardStatusIcon } from './ScanCaptureGuide';

const round1 = (n: number): number => Math.round(n * 10) / 10;

function measuredFromKey(scene: SceneTrace): string {
  if (scene.reference?.kind === 'strip') return 'scan.stripMeasured';
  if (scene.reference?.kind === 'paper') return 'scan.paperMeasured';
  if (!scene.grid) return 'scan.cardMeasured';
  return scene.grid.kind === 'sheet' ? 'scan.gridMeasured' : 'scan.baseplateMeasured';
}

interface ScanScaleStatusProps {
  readonly scene: SceneTrace;
  /** The tools on screen, largest first. */
  readonly shown: readonly SceneShape[];
  readonly cardSteep: boolean;
  /** The reader says the card that sized the scan is something else. */
  readonly onNotCard?: () => void;
  /** Sizes the scan from the length the reader knows for its one tool, in millimetres. */
  readonly onSetLength?: (lengthMm: number) => void;
  /** A redraw or an upload is under way, so the scale cannot change yet. */
  readonly disabled?: boolean;
}

/** What sized the scan and how far to trust it, or how to give it a size. */
export function ScanScaleStatus({
  scene,
  shown,
  cardSteep,
  onNotCard,
  onSetLength,
  disabled = false,
}: ScanScaleStatusProps) {
  const t = useTranslation();
  const { readoutValue, symbol, mmTitle } = useMeasureUnit();
  // Held by the tool's outline: the other side's trace, or a redraw, closes the field.
  const [editingOutline, setEditingOutline] = useState<readonly Point[] | null>(null);
  const editing = editingOutline !== null && editingOutline === shown[0]?.imagePoints;
  const setEditing = (open: boolean) =>
    setEditingOutline(open ? (shown[0]?.imagePoints ?? null) : null);
  const measured = scene.units === 'mm' && shown[0] ? toolSize(shown[0].outputPoints) : null;
  // With several tools, each row of the list sets its own.
  const lengthOf = shown.length === 1 && onSetLength ? onSetLength : null;
  const notCard = onNotCard && scene.reference?.kind === 'card' ? onNotCard : null;
  const actions = (notCard || lengthOf) && !editing && (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {notCard && (
        <Button variant="secondary" size="sm" onClick={notCard}>
          {t('scan.notCard')}
        </Button>
      )}
      {lengthOf && (
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setEditing(true)}>
          {t('scan.review.setLength')}
        </Button>
      )}
    </div>
  );
  const field = lengthOf && editing && (
    <div className="mt-1.5">
      <ToolLengthField
        index={1}
        currentMm={measured?.long ?? null}
        disabled={disabled}
        onCancel={() => setEditing(false)}
        onSet={(mm) => {
          setEditing(false);
          lengthOf(mm);
        }}
      />
    </div>
  );
  return (
    <div
      className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
        measured ? 'border-success/40 bg-success/10' : 'border-warning bg-warning-muted'
      }`}
    >
      <CardStatusIcon ok={measured !== null} />
      {measured ? (
        <div className="flex flex-col gap-0.5 text-left">
          <p
            className="text-sm font-semibold text-content"
            title={shown.length > 1 ? undefined : mmTitle(measured.long, measured.short)}
          >
            {shown.length > 1
              ? t('scan.review.toolsFound', { count: shown.length })
              : t('binDesigner.cutouts.scanImport.resultSize', {
                  width: readoutValue(measured.long),
                  depth: readoutValue(measured.short),
                  unit: symbol,
                })}
          </p>
          <p className="text-xs text-success">
            {scene.reference?.kind === 'ruler'
              ? t(
                  scene.reference.ruler.fromPhoto
                    ? 'scan.aiTrace.scale.measured'
                    : 'scan.toolLengthMeasured',
                  { length: readoutValue(scene.reference.ruler.lengthMm), unit: symbol }
                )
              : t(measuredFromKey(scene))}
          </p>
          {/* With one tool there is no list to carry the note. */}
          {shown.length === 1 && shown[0].underStrip && (
            <p className="text-xs text-warning">{t('scan.review.underStrip')}</p>
          )}
          {shown.length === 1 && shown[0].offSheet && (
            <p className="text-xs text-warning">{t('scan.review.offSheet')}</p>
          )}
          {scene.grid && (
            <p className="text-xs text-content-secondary">
              {t(scene.grid.kind === 'sheet' ? 'scan.gridDetail' : 'scan.baseplateDetail', {
                count: scene.grid.cells.length,
                rms: round1(scene.grid.rmsMm),
              })}
            </p>
          )}
          {scene.grid?.kind === 'baseplate' && (
            <p className="text-xs text-content-tertiary">{t('scan.baseplateAccuracyHint')}</p>
          )}
          {cardSteep && <p className="text-xs text-warning">{t('scan.cardSteepAngle')}</p>}
          {actions}
          {field}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5 text-left">
          <p className="text-sm font-semibold text-warning">
            {t('binDesigner.cutouts.traceView.scale.none')}
          </p>
          <p className="text-xs text-content-secondary">{t('scan.noReferenceHint')}</p>
          {actions}
          {field}
        </div>
      )}
    </div>
  );
}
