import type { CheckFinding, MemberedFinding } from '@/agent/contract';
import { isOk } from '@/core/result';
import { getAllFeatureStatuses } from '@/shared/constraints/engine';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { slantedBinFitsBed } from '@/shared/utils/slantPlan';
import type { BinParams } from '../types';
import { checkLidCompatibility } from '@/shared/utils/lidCompatibility';
import { validateBinParams } from './validation';

const SAFE_KEY = /[^A-Za-z0-9_.-]/g;

export function checkDesignOnBed(
  params: BinParams,
  bedWidthMm: number,
  bedDepthMm: number
): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const valid = validateBinParams(params);
  if (!isOk(valid)) {
    const key = (valid.error.field ?? valid.error.code).replace(SAFE_KEY, '').slice(0, 64);
    findings.push({ code: 'sizeOutOfRange', severity: 'problem', ...(key ? { key } : {}) });
  }
  for (const status of getAllFeatureStatuses(params).values()) {
    if (status.enabled && !status.available) {
      findings.push({ code: 'featureUnavailable', severity: 'warning', key: status.feature });
    }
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
