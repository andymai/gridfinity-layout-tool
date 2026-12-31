import type { CheckFinding, MemberedFinding } from '@/agent/contract';
import { snapToHalf } from '@/core/constants';
import { roundHeightUnits } from '@/core/types';
import { DESIGNER_CONSTRAINTS, minHeightUnits } from '@/features/bin-designer/constants/gridfinity';
import { getAllFeatureStatuses } from '@/shared/constraints/engine';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { slantedBinFitsBed } from '@/shared/utils/slantPlan';
import type { BinParams } from '../types';
import { checkLidCompatibility } from '@/shared/utils/lidCompatibility';
import { idleSettings } from '@/features/bin-designer/utils/idleSettings';
import { binParamProblems } from '@/features/bin-designer/utils/validation';

const SAFE_KEY = /[^A-Za-z0-9_.-]/g;

function offStep(
  params: BinParams,
  field: string | undefined
): Pick<CheckFinding, 'value' | 'nearestStep'> {
  if (field !== 'width' && field !== 'depth' && field !== 'height') return {};
  const value = params[field];
  if (!Number.isFinite(value)) return {};
  const { MIN_DIMENSION, MAX_DIMENSION, MAX_HEIGHT } = DESIGNER_CONSTRAINTS;
  const [nearest, min, max] =
    field === 'height'
      ? [roundHeightUnits(value), minHeightUnits(params.base, params.heightUnitMm), MAX_HEIGHT]
      : [snapToHalf(value), MIN_DIMENSION, MAX_DIMENSION];
  return { value, nearestStep: Math.min(max, Math.max(min, nearest)) };
}

export function checkDesignOnBed(
  params: BinParams,
  bedWidthMm: number,
  bedDepthMm: number
): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const named = new Set<string>();
  for (const { error } of binParamProblems(params)) {
    const { code, field } = error;
    const key = (field ?? code).replace(SAFE_KEY, '').slice(0, 64);
    const step = code === 'INVALID_STEP' ? offStep(params, field) : {};
    const row = `${key} ${step.value ?? ''}`;
    if (named.has(row)) continue;
    named.add(row);
    findings.push({
      code: 'sizeOutOfRange',
      severity: 'problem',
      ...(key ? { key } : {}),
      ...step,
    });
  }
  for (const status of getAllFeatureStatuses(params).values()) {
    if (status.enabled && !status.available) {
      findings.push({ code: 'featureUnavailable', severity: 'warning', key: status.feature });
    }
  }
  for (const key of idleSettings(params)) {
    findings.push({ code: 'featureUnavailable', severity: 'warning', key });
  }
  if (params.lid.enabled) {
    for (const issue of checkLidCompatibility(params)) {
      findings.push({
        code: 'lidIssue',
        severity: issue.severity === 'blocker' ? 'problem' : 'warning',
        key: issue.id,
      });
    }
  }
  const fit = binBedFit(params, bedWidthMm, bedDepthMm);
  if (!slantedBinFitsBed(params, bedWidthMm, bedDepthMm) || fit.keptWhole) {
    findings.push({ code: 'partOverBed', severity: 'problem', mm: bedWidthMm });
  } else if (binNeedsSplit(params, fit)) {
    findings.push({ code: 'needsSplit', severity: 'warning', mm: bedWidthMm });
  }
  return findings;
}

/** {@link checkDesignOnBed} for a comparison of two runs, which keys each finding by its code and `key`. */
export function checkDesignOnBedMembers(
  params: BinParams,
  bedWidthMm: number,
  bedDepthMm: number
): MemberedFinding[] {
  return checkDesignOnBed(params, bedWidthMm, bedDepthMm).map((finding) => ({
    finding,
    members: [],
  }));
}
