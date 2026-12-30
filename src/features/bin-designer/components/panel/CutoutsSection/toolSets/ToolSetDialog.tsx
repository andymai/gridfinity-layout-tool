import { useMemo, useState } from 'react';
import { Button, Dialog, NumberField, SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import { isErr } from '@/core/result';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import type { ToolFamilyId, ToolSetSpec, ToolUnits } from '@/features/bin-designer/types';
import {
  DEFAULT_TOOL_SET_CLEARANCE_MM,
  DEFAULT_TOOL_SET_LABEL_MM,
  TOOL_FAMILY_IDS,
  TOOL_SET_LIMITS,
} from '@/features/bin-designer/types';
import { ExperimentalBadge } from '@/shared/components/ExperimentalBadge/ExperimentalBadge';
import { FeatureToggle } from '@/shared/components/FeatureToggle/FeatureToggle';
import {
  setLimitOnBed,
  sizeEntries,
  standsUpright,
  TOOL_FAMILIES,
} from '@/shared/toolSets/catalog';
import { generateToolSet, type ToolSetNames } from '@/shared/toolSets/generateToolSet';
import { CellCounts } from './CellCounts';
import { ToolSetPreview } from './ToolSetPreview';
import { useToolSets, type ToolSetFailure } from './useToolSets';
import { partsOf } from '@/features/bin-designer/utils/toolSetMembership';
import { openRoom, planToolSetPlacement, planToolSetRebuild } from './planToolSetPlacement';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';

export interface ToolSetDialogProps {
  /** The set to edit, or null to add a new one. */
  readonly setId: string | null;
  readonly onClose: () => void;
}

const firstPreset = (family: ToolFamilyId, units: ToolUnits): string[] => [
  ...(TOOL_FAMILIES[family].presets[units].at(0) ?? []),
];

function defaultSpec(): ToolSetSpec {
  return {
    family: 'combinationWrench',
    units: 'metric',
    sizes: firstPreset('combinationWrench', 'metric'),
    style: 'flat',
    clearanceMm: DEFAULT_TOOL_SET_CLEARANCE_MM,
    labelSizeMm: DEFAULT_TOOL_SET_LABEL_MM,
    fingerChannel: true,
  };
}

const PREVIEW_NAMES: ToolSetNames = { pocket: (size) => size, channel: '' };

function previewIdSequence(): () => string {
  let n = 0;
  return () => `preview-${n++}`;
}

function blockerOf(
  failure: ToolSetFailure | null,
  locked: boolean,
  noRoom: boolean
): ToolSetFailure | null {
  if (failure !== null) return failure;
  if (locked) return 'locked';
  if (noRoom) return 'noRoom';
  return null;
}

export function ToolSetDialog({ setId, onClose }: ToolSetDialogProps) {
  const t = useTranslation();
  const existing = useDesignerStore((s) =>
    setId === null ? undefined : s.params.cutoutToolSets?.[setId]
  );
  const [spec, setSpec] = useState<ToolSetSpec>(() => existing ?? defaultSpec());
  // Settled when the dialog opens: if the set's recipe goes away meanwhile (a
  // sync from another device), Update still rebuilds that set rather than
  // adding a second one.
  const [editSetId] = useState(() => (existing !== undefined ? setId : null));
  const editing = editSetId !== null;
  const { insertSet, rebuildSet } = useToolSets();
  const { printBedSize, printBedDepth } = useLayoutPrintBed();
  const params = useDesignerStore((s) => s.params);
  const halfGridMode = useDesignerStore((s) => s.ui.halfGridMode);
  const [failure, setFailure] = useState<ToolSetFailure | null>(null);

  const family = TOOL_FAMILIES[spec.family];
  const upright = standsUpright(family);
  const entries = family.table[spec.units];
  const parts = useMemo(
    () => (editSetId === null ? [] : partsOf(params.cutouts, editSetId, params.cutoutToolSets)),
    [editSetId, params.cutouts, params.cutoutToolSets]
  );
  const preview = useMemo(() => {
    return generateToolSet(spec, TOOL_FAMILIES[spec.family], {
      setId: 'preview',
      idFor: previewIdSequence(),
      names: PREVIEW_NAMES,
      maxWidthMm: setLimitOnBed(printBedSize),
      room: openRoom(
        params,
        params.cutouts.filter((c) => !parts.includes(c))
      ),
    });
  }, [spec, printBedSize, params, parts]);
  const plan = useMemo(() => {
    if (!preview) return null;
    return editSetId !== null
      ? planToolSetRebuild(params, editSetId, preview, halfGridMode)
      : planToolSetPlacement(params, preview, halfGridMode);
  }, [preview, editSetId, params, halfGridMode]);
  const locked = parts.some((c) => c.locked === true);
  const blocker = blockerOf(failure, locked, preview !== null && plan === null);

  const grown = useMemo(
    () =>
      plan && (plan.size !== null || plan.height !== null)
        ? {
            width: plan.size?.width ?? params.width,
            depth: plan.size?.depth ?? params.depth,
            height: plan.height ?? params.height,
          }
        : null,
    [plan, params]
  );

  // Read off the bin the add or update would make, through the same bed-fit
  // test the export uses, so a bin that fits turned or on the diagonal is not
  // reported. Asked with splitting on: with it off the fit keeps the bin whole
  // and reports no split, which would hide that the bin overruns the bed.
  const bedNote = useMemo((): 'pieces' | 'whole' | null => {
    if (!plan) return null;
    const planned = { ...params, ...grown, splitToFitBed: undefined };
    if (!binNeedsSplit(planned, binBedFit(planned, printBedSize, printBedDepth))) return null;
    return params.splitToFitBed === false ? 'whole' : 'pieces';
  }, [plan, grown, params, printBedSize, printBedDepth]);

  const update = (patch: Partial<ToolSetSpec>) => {
    setFailure(null);
    setSpec((s) => ({ ...s, ...patch }));
  };
  const toggleSize = (key: string) =>
    update({
      sizes: spec.sizes.includes(key) ? spec.sizes.filter((k) => k !== key) : [...spec.sizes, key],
    });
  const setUnits = (units: ToolUnits) => {
    if (units !== spec.units) update({ units, sizes: firstPreset(spec.family, units) });
  };
  const setFamily = (id: ToolFamilyId) => {
    if (id === spec.family) return;
    const stands = standsUpright(TOOL_FAMILIES[id]);
    update({
      family: id,
      sizes: firstPreset(id, spec.units),
      fingerChannel: stands === upright ? spec.fingerChannel : !stands,
    });
  };

  const submit = () => {
    const result = editSetId !== null ? rebuildSet(editSetId, spec) : insertSet(spec);
    if (isErr(result)) {
      setFailure(result.error);
      return;
    }
    onClose();
  };

  const rangeLabel = (keys: readonly string[]) => {
    const sorted = sizeEntries(family, spec.units, keys);
    return t('binDesigner.toolSets.presetRange', {
      from: sorted.at(0)?.key ?? '',
      to: sorted.at(-1)?.key ?? '',
      n: sorted.length,
    });
  };

  return (
    <Dialog.Root open onClose={onClose} size="lg">
      <Dialog.Header
        closeAriaLabel={t('common.closeDialog')}
        title={t(editing ? 'binDesigner.toolSets.editTitle' : 'binDesigner.toolSets.addTitle')}
      />
      <Dialog.Body>
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <p className="text-sm text-content-secondary">{t('binDesigner.toolSets.intro')}</p>
            <ExperimentalBadge />
          </div>
          {editing && (
            <p className="text-xs text-warning">{t('binDesigner.toolSets.rebuildWarning')}</p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl<ToolFamilyId>
              aria-label={t('binDesigner.toolSets.kind')}
              size="sm"
              value={spec.family}
              onChange={setFamily}
              options={TOOL_FAMILY_IDS.map((id) => ({
                value: id,
                label: t(TOOL_FAMILIES[id].text.name),
              }))}
            />
            {spec.family !== 'roundCell' && (
              <SegmentedControl<ToolUnits>
                aria-label={t('binDesigner.toolSets.units')}
                size="sm"
                value={spec.units}
                onChange={setUnits}
                options={[
                  { value: 'metric', label: t('binDesigner.toolSets.unitsMetric') },
                  { value: 'sae', label: t('binDesigner.toolSets.unitsSae') },
                ]}
              />
            )}
          </div>

          {spec.family === 'roundCell' ? (
            <CellCounts sizes={spec.sizes} onChange={(sizes) => update({ sizes })} />
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-content-secondary">
                  {t('binDesigner.toolSets.presets')}
                </span>
                {family.presets[spec.units].map((preset) => (
                  <Button
                    key={preset.join(',')}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => update({ sizes: [...preset] })}
                  >
                    {rangeLabel(preset)}
                  </Button>
                ))}
              </div>
              <div
                role="group"
                aria-label={t('binDesigner.toolSets.sizes')}
                className="flex flex-wrap gap-1"
              >
                {entries.map((entry) => {
                  const on = spec.sizes.includes(entry.key);
                  return (
                    <Button
                      key={entry.key}
                      type="button"
                      variant={on ? 'primary' : 'ghost'}
                      size="sm"
                      aria-pressed={on}
                      disabled={!on && spec.sizes.length >= TOOL_SET_LIMITS.maxSizes}
                      onClick={() => toggleSize(entry.key)}
                    >
                      {entry.key}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <FeatureToggle
              label={t('binDesigner.toolSets.engraveSizes')}
              checked={spec.labelSizeMm > 0}
              onChange={() =>
                update({ labelSizeMm: spec.labelSizeMm > 0 ? 0 : DEFAULT_TOOL_SET_LABEL_MM })
              }
            />
            {!upright && (
              <FeatureToggle
                label={t('binDesigner.toolSets.fingerChannel')}
                checked={spec.fingerChannel}
                onChange={() => update({ fingerChannel: !spec.fingerChannel })}
              />
            )}
            <NumberField
              label={t('binDesigner.toolSets.clearance')}
              value={spec.clearanceMm}
              onChange={(v) => update({ clearanceMm: v })}
              min={TOOL_SET_LIMITS.clearanceMm.min}
              max={TOOL_SET_LIMITS.clearanceMm.max}
              step={0.05}
              unit="mm"
              precision={2}
              size="sm"
            />
          </div>

          {preview ? (
            <ToolSetPreview set={preview} />
          ) : (
            <p className="text-sm text-content-secondary">{t('binDesigner.toolSets.noSizes')}</p>
          )}
          {preview && (
            <p className="text-xs text-content-secondary">
              {t('binDesigner.toolSets.summary', {
                width: Math.round(preview.width),
                depth: Math.round(preview.depth),
              })}{' '}
              {grown && `${t('binDesigner.toolSets.grows', grown)} `}
              {t('binDesigner.toolSets.fitNote')}
              {family.text.note && ` ${t(family.text.note)}`}
            </p>
          )}
          {bedNote && (
            <p className="text-xs text-content-secondary">
              {t(
                bedNote === 'pieces'
                  ? 'binDesigner.toolSets.overBed'
                  : 'binDesigner.toolSets.overBedWhole'
              )}
            </p>
          )}
          {preview?.channelDropped && family.text.noChannel && (
            <p className="text-xs text-content-secondary">{t(family.text.noChannel)}</p>
          )}
        </div>
      </Dialog.Body>
      <Dialog.Footer
        leading={
          blocker && blocker !== 'empty' ? (
            <p role="alert" className="text-xs text-error">
              {t(
                blocker === 'locked' ? 'binDesigner.toolSets.locked' : 'binDesigner.toolSets.noRoom'
              )}
            </p>
          ) : undefined
        }
      >
        <Button type="button" variant="ghost" className="shrink-0" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          variant="primary"
          className="shrink-0"
          onClick={submit}
          disabled={!preview || blocker !== null}
        >
          {t(editing ? 'binDesigner.toolSets.update' : 'binDesigner.toolSets.add')}
        </Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
