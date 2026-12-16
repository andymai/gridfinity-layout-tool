import type { BaseplateScreen } from '@/agent/contract/baseplateScreen';
import type { CheckFinding, OnScreen } from '@/agent/contract';
import { DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreenLimits';
import { isPreviewShowing } from '@/features/baseplate/store/baseplatePageStore';
import type { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import type { PlateWarning } from '@/features/baseplate/utils/plateWarnings';

type PageState = ReturnType<typeof useBaseplatePageStore.getState>;

/** A warning of the baseplate panel, as a finding of the page's checks. */
export function plateWarningFinding(warning: PlateWarning): CheckFinding {
  switch (warning.kind) {
    case 'shapedPaddingIgnored':
      return { code: 'paddingIgnored', severity: 'warning' };
    case 'stackPrint': {
      const height =
        warning.status === 'buildHeightCapped' || warning.status === 'plateTooTall'
          ? { mm: Math.max(0, Math.round(warning.maxPrintHeightMm)) }
          : {};
      return {
        code: 'stackPrintBlocked',
        severity: warning.status === 'plateTooTall' ? 'problem' : 'warning',
        key: warning.status,
        ...height,
      };
    }
    case 'snapClipTooThin':
      return { code: 'snapClipTooThin', severity: 'warning' };
    case 'seamsWithoutConnector':
      return { code: 'seamsWithoutConnector', severity: 'warning' };
    case 'mountMagnetsTooDeep':
      return {
        code: 'mountMagnetsTooDeep',
        severity: 'warning',
        mm: Math.max(0, Math.round(warning.maxMm * 10) / 10),
      };
  }
}

const ENGINE_FAILURES: Partial<Record<PageState['wasmStatus'], string>> = {
  unsupported: 'This browser cannot run the 3D engine.',
  error: 'The 3D engine failed to load.',
};

/**
 * What the baseplate page shows. The page starts a build in the same commit
 * as each edit, so a complete build is of the current settings.
 */
export function baseplateScreenOf(
  page: Pick<
    PageState,
    | 'wasmStatus'
    | 'generation'
    | 'keptFailure'
    | 'previewParams'
    | 'previewGridShift'
    | 'previewLowProfile'
  >,
  findings: readonly CheckFinding[]
): BaseplateScreen {
  const listed = [...findings];
  const proposal = isPreviewShowing(page);
  const engine = ENGINE_FAILURES[page.wasmStatus];
  if (engine !== undefined) {
    return {
      build: 'failed',
      proposal,
      failure: { message: engine, engine: true, earlierPlate: false },
      findings: listed,
    };
  }
  const { status, mesh } = page.generation;
  const failedWith = (message: string | null, earlierPlate: boolean): BaseplateScreen => ({
    build: 'failed',
    proposal,
    failure:
      message === null
        ? null
        : { message: message.slice(0, DESIGN_SCREEN_LIMITS.MESSAGE), engine: false, earlierPlate },
    findings: listed,
  });
  if (status === 'error') return failedWith(mesh?.error ?? null, false);
  if (status === 'complete' && page.keptFailure !== null) return failedWith(page.keptFailure, true);
  return {
    build: status === 'complete' ? 'built' : 'building',
    proposal,
    failure: null,
    findings: listed,
  };
}

/** The hint for a question from the baseplate page: a failed build first, then any finding. */
export function baseplateOnScreen(screen: BaseplateScreen | null): OnScreen | undefined {
  if (screen === null) return undefined;
  if (screen.build === 'failed') return 'failedBuild';
  return screen.findings.length > 0 ? 'warnings' : undefined;
}
