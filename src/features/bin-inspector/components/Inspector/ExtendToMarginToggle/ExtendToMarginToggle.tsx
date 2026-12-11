/**
 * "Extend into drawer margin" toggle for a placed bin + optional wall
 * taper.
 *
 * When a baseplate adds drawer-fit padding, a bin against a padded edge can
 * extend its walls into that margin. The per-bin flag is stored on the Bin; the
 * actual overhang is derived live from the current padding at render/export
 * (see `@/shared/utils/drawerMargin`). The control appears only when the bin
 * abuts a padded edge; it requires a linked design (only linked bins generate
 * geometry), so it's disabled with a hint until one is linked, and stays
 * disabled for an imported mesh or an assembly, which print as stored.
 *
 * The taper angles the wall outward from the padding-wide base up to the rim so
 * the bin reaches into a drawer's curved sides; the per-side reach is derived
 * from the padding, so only the profile, band height and flare (or a draft's
 * lean) are stored on the Bin. It composes with an over-tiled baseplate: those
 * overhang feet are framed from the base, which the flare only widens above. On
 * a drawer edge with no padding, only the taper control shows, and it turns the
 * margin flag on and off with it.
 */

import { SegmentedControl, SliderInput } from '@/design-system';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import type { SegmentedControlOption } from '@/design-system';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import {
  binCanExtendToMargin,
  binTouchesDrawerEdge,
  designKindExtendsToMargin,
  placedTaperWallMm,
} from '@/shared/utils/drawerMargin';
import { draftAnglesFromFlare, draftFlareSides, maxDraftAngleDeg } from '@/shared/utils/wallDraft';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { useTranslation } from '@/i18n';
import { LabelInfo } from '@/shared/components/InfoDot';
import type { Bin, Drawer, StoredBaseplateParams } from '@/core/types';
import type { Result, LayoutError } from '@/core/result';

interface ExtendToMarginToggleProps {
  bin: Bin;
  drawer: Drawer;
  baseplate: StoredBaseplateParams | undefined;
  variant?: 'desktop' | 'mobile';
}

// Default mm per height unit; the generator clamps the band to the exact wall
// height, so an approximate cap here only bounds the slider range.
const HEIGHT_UNIT_MM = 7;
const TAPER_BAND_STEP = 0.5;
// One full grid unit, matching the designer's flare cap.
const MAX_FLARE_MM = 42;

type MarginTaper = NonNullable<Bin['marginTaper']>;

const allSides = (n: number): { left: number; right: number; front: number; back: number } => ({
  left: n,
  right: n,
  front: n,
  back: n,
});

export function ExtendToMarginToggle({
  bin,
  drawer,
  baseplate,
  variant = 'desktop',
}: ExtendToMarginToggleProps) {
  const t = useTranslation();
  const { updateBin } = useMutations();
  const designKinds = useLinkedDesignKinds();

  const padded = binCanExtendToMargin(bin, drawer, baseplate);
  if (!padded && !binTouchesDrawerEdge(bin, drawer)) return null;

  const linkedId = bin.linkedDesignId;
  const linked = linkedId !== undefined;
  const extendable = linked && designKindExtendsToMargin(designKinds.get(linkedId));
  if (!padded && !extendable) return null;
  const canTaper = extendable && (!padded || bin.extendToMargin === true);

  const marginTaper = bin.marginTaper;
  const taperOn = marginTaper?.enabled === true && (padded || bin.extendToMargin === true);
  const maxBand = Math.max(TAPER_BAND_STEP, Math.round(bin.height * HEIGHT_UNIT_MM));
  const isDraft = marginTaper?.profile === 'draft';
  const wallMm = placedTaperWallMm(bin);
  const lean = marginTaper?.angleDeg ?? 0;
  const leanLimit = Math.floor(maxDraftAngleDeg(wallMm) * 10) / 10;

  const profileOptions: SegmentedControlOption<MarginTaper['profile']>[] = [
    { value: 'chamfer', label: t('inspector.taper.chamfer') },
    { value: 'fillet', label: t('inspector.taper.fillet') },
    { value: 'draft', label: t('inspector.taper.draft') },
  ];

  // Returns the mutation Result (the callers arrow-return it, matching the
  // extend-to-margin toggle) — marginTaper is non-spatial, so it can't fail
  // placement and there is nothing to recover on the UI side.
  const setTaper = (
    partial: Partial<MarginTaper>,
    extendToMargin?: boolean
  ): Result<void, LayoutError> => {
    const prevBand = marginTaper?.bandHeight ?? 0;
    return updateBin(bin.id, {
      ...(extendToMargin === undefined ? {} : { extendToMargin }),
      marginTaper: {
        ...marginTaper,
        profile: marginTaper?.profile ?? 'chamfer',
        bandHeight: prevBand > 0 ? prevBand : Math.max(TAPER_BAND_STEP, Math.round(maxBand / 3)),
        enabled: marginTaper?.enabled ?? true,
        ...partial,
      },
    });
  };

  // A switch between a draft and a flare keeps the rim where it is.
  const setProfile = (profile: MarginTaper['profile']): Result<void, LayoutError> => {
    if (profile === 'draft' && !isDraft) {
      const angleDeg = draftAnglesFromFlare(allSides(marginTaper?.flare ?? 0), wallMm).left;
      return setTaper({ profile, angleDeg });
    }
    if (profile !== 'draft' && isDraft) {
      return setTaper({ profile, flare: draftFlareSides(allSides(lean), wallMm).left });
    }
    return setTaper({ profile });
  };

  // Without padding the margin flag does nothing alone, so the taper carries it.
  const toggleTaper = (): Result<void, LayoutError> =>
    setTaper({ enabled: !taperOn }, padded ? undefined : !taperOn);

  return (
    <div>
      {padded && (
        <>
          <FeatureToggle
            variant={variant}
            label={t('inspector.extendToMargin')}
            checked={extendable && bin.extendToMargin === true}
            disabled={!extendable}
            onChange={() => updateBin(bin.id, { extendToMargin: bin.extendToMargin !== true })}
          />
          <p className="mt-1 px-2 text-micro leading-snug text-content-disabled">
            {!linked
              ? t('inspector.extendToMargin.needsLink')
              : extendable
                ? t('inspector.extendToMargin.hint')
                : t('inspector.extendToMargin.fixedShape')}
          </p>
        </>
      )}

      {canTaper && (
        <div className={padded ? 'mt-2' : undefined}>
          <FeatureToggle
            variant={variant}
            label={t('inspector.taper')}
            checked={taperOn}
            onChange={toggleTaper}
          />
          {!padded && (
            <p className="mt-1 px-2 text-micro leading-snug text-content-disabled">
              {t('inspector.taper.noPadding')}
            </p>
          )}
          {taperOn && (
            <div className="mt-1 flex flex-col gap-2 px-2">
              <SegmentedControl
                options={profileOptions}
                value={marginTaper.profile}
                onChange={setProfile}
                aria-label={t('inspector.taper.profile')}
                size="sm"
                fullWidth
              />
              {isDraft ? (
                <>
                  <SliderInput
                    label={t('inspector.taper.lean')}
                    value={lean}
                    onChange={(angleDeg) => setTaper({ angleDeg })}
                    min={DESIGNER_CONSTRAINTS.MIN_DRAFT_ANGLE}
                    max={DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE}
                    step={DESIGNER_CONSTRAINTS.DRAFT_ANGLE_STEP}
                    unit="°"
                  />
                  {lean > leanLimit && (
                    <p className="text-micro leading-snug text-content-tertiary">
                      {t('binDesigner.overhang.taper.draftCapped', { angle: leanLimit })}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <SliderInput
                    label={t('inspector.taper.height')}
                    value={marginTaper.bandHeight}
                    onChange={(bandHeight) => setTaper({ bandHeight })}
                    min={0}
                    max={maxBand}
                    step={TAPER_BAND_STEP}
                    unit="mm"
                  />
                  <SliderInput
                    label={t('inspector.taper.flare')}
                    value={marginTaper.flare ?? 0}
                    onChange={(flare) => setTaper({ flare })}
                    min={0}
                    max={MAX_FLARE_MM}
                    step={TAPER_BAND_STEP}
                    unit="mm"
                    labelAddon={
                      <LabelInfo label={t('inspector.taper.flare')}>
                        {t('inspector.taper.flareDetail')}
                      </LabelInfo>
                    }
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
