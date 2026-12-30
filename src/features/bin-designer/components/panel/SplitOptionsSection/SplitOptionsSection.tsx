import { FeatureToggle } from '../FeatureToggle';
import { Hint } from '../shared';
import { WALL_CONNECTORS_TARGET } from '@/features/bin-designer/search/controlAvailability';
import { useTranslation } from '@/i18n';
import { SegmentedControl } from '@/design-system';
import { useSplitOptionsSection, type SplitModeChoice } from './useSplitOptionsSection';

const AXIS_KEYS = {
  width: 'binDesigner.splitAxisWidth',
  depth: 'binDesigner.splitAxisDepth',
  both: 'binDesigner.splitAxisBoth',
} as const;

const SPLIT_MODE_KEYS = {
  equal: 'splitMode.equal',
  gridLines: 'splitMode.gridLines',
} as const;

export function SplitOptionsSection() {
  const t = useTranslation();
  const {
    needsSplit,
    keptWhole,
    splitToFitBed,
    cutsAlongGridLines,
    gridLinesGaveWay,
    splitModeChoice,
    appSplitMode,
    printBedSize,
    pieceCount,
    splitAxis,
    config,
    handlers,
    nozzleSizeMm,
    showNozzleNotice,
    alignmentUnavailable,
    alignmentLock,
  } = useSplitOptionsSection();

  return (
    <div className="space-y-3">
      {needsSplit && (
        <p className="text-xs text-content-secondary">
          {t('binDesigner.splitAxisInfo', {
            axis: t(AXIS_KEYS[splitAxis]),
            count: pieceCount,
          })}
        </p>
      )}

      {keptWhole && (
        <p className="text-label leading-relaxed text-warning">
          {t('binDesigner.printFit.keptWhole', {
            width: printBedSize.width,
            depth: printBedSize.depth,
          })}
        </p>
      )}

      <div className="space-y-1">
        <FeatureToggle
          label={t('binDesigner.splitToFitBed')}
          checked={splitToFitBed}
          onChange={handlers.toggleSplitToFitBed}
        />
        <Hint>{t('binDesigner.splitToFitBedHint')}</Hint>
      </div>

      {needsSplit && (
        <>
          <div className="space-y-1">
            <p className="text-xs text-content-secondary">{t('splitMode.label')}</p>
            <SegmentedControl<SplitModeChoice>
              size="sm"
              fullWidth
              aria-label={t('splitMode.label')}
              value={splitModeChoice}
              onChange={handlers.chooseSplitMode}
              options={[
                {
                  value: 'default',
                  label: t('splitMode.default'),
                  title: t('splitMode.defaultTitle', { mode: t(SPLIT_MODE_KEYS[appSplitMode]) }),
                },
                { value: 'equal', label: t('splitMode.equal') },
                { value: 'gridLines', label: t('splitMode.gridLines') },
              ]}
            />
            {splitModeChoice === 'default' && (
              <Hint>{t('splitMode.defaultTitle', { mode: t(SPLIT_MODE_KEYS[appSplitMode]) })}</Hint>
            )}
            {cutsAlongGridLines && (
              <Hint>
                {t(
                  gridLinesGaveWay
                    ? 'binDesigner.splitAlongGridLinesGaveWay'
                    : 'binDesigner.splitAlongGridLinesHint'
                )}
              </Hint>
            )}
          </div>

          <FeatureToggle
            label={t('binDesigner.splitConnectors')}
            checked={config.enabled && !alignmentUnavailable}
            onChange={handlers.toggleEnabled}
            disabledReason={alignmentLock}
          />

          <FeatureToggle
            label={t('binDesigner.splitWallConnectors')}
            helpTarget={WALL_CONNECTORS_TARGET}
            checked={config.wallConnector === 'key'}
            onChange={handlers.toggleWallConnector}
          />

          {showNozzleNotice && (
            <Hint info={t('binDesigner.splitConnectorNozzleNotice', { nozzle: nozzleSizeMm })}>
              {t('binDesigner.splitConnectorNozzleNoticeShort', { nozzle: nozzleSizeMm })}
            </Hint>
          )}
        </>
      )}
    </div>
  );
}
