import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useFindCause } from '../../hooks/useFindCause';
import { useVariantContext } from '../../hooks/useVariantContext';
import { openParentDesign } from '../../utils/openParentDesign';
import type { TryBuild } from '../../utils/findBuildCause';
import type { BuildCulprit } from '../../utils/buildFeatures';
import { featureLabelKey } from '../../utils/buildFeatures';
import { useDesignerStore } from '../../store';
import { derivedLabel } from '../panel/CutoutsSection/shapeListModel';

const BUTTON_CLASS =
  'inline-flex items-center rounded-md bg-surface-elevated px-3 py-1.5 text-xs font-medium text-content-secondary shadow-sm transition-colors hover:bg-surface-hover hover:text-content';

interface FindCauseProps {
  readonly tryBuild?: TryBuild;
  /** An export's search shows its own text when the export builds now. */
  readonly source?: 'preview' | 'export';
}

function useCulpritName(culprit: BuildCulprit | null): string {
  const t = useTranslation();
  const cutouts = useDesignerStore((s) => s.params.cutouts);
  if (culprit === null) return '';
  if (culprit.kind === 'feature') return t(featureLabelKey(culprit.id));
  const pocket = cutouts.find((c) => c.id === culprit.id);
  if (!pocket) return '';
  const derived = derivedLabel(pocket);
  return t('binDesigner.findCause.pocketNamed', {
    name: pocket.name?.trim() || t(derived.key, derived.values),
  });
}

export function FindCause({ tryBuild, source = 'preview' }: FindCauseProps) {
  const t = useTranslation();
  const { state, start, stop, fix } = useFindCause(tryBuild);
  const culprit =
    state.phase === 'found' && state.cause.kind === 'culprit' ? state.cause.culprit : null;
  const name = useCulpritName(culprit);
  const variant = useVariantContext(useDesignerStore((s) => s.currentDesignId));

  if (state.phase === 'idle' || state.phase === 'failed') {
    return (
      <div className="mt-2 flex flex-col items-center gap-1.5">
        {state.phase === 'failed' && (
          <p className="text-xs text-content-secondary">{t('binDesigner.findCause.failed')}</p>
        )}
        <Button
          variant="secondary"
          onClick={start}
          className={BUTTON_CLASS}
          title={t('binDesigner.findCause.startHint')}
        >
          {t('binDesigner.findCause.start')}
        </Button>
      </div>
    );
  }

  if (state.phase === 'running') {
    return (
      <div className="mt-2 flex items-center justify-center gap-2 text-xs text-content-tertiary">
        <span aria-live="off">
          {t('binDesigner.findCause.running', { done: state.done + 1, total: state.total })}
        </span>
        <Button variant="secondary" onClick={stop} className={BUTTON_CLASS}>
          {t('binDesigner.findCause.stop')}
        </Button>
      </div>
    );
  }

  if (culprit === null) {
    const kind = state.cause.kind === 'culprit' ? 'none' : state.cause.kind;
    const text =
      kind === 'builds' && source === 'export'
        ? t('binDesigner.findCause.exportBuilds')
        : t(`binDesigner.findCause.${kind}`);
    return <p className="mt-2 text-xs text-content-secondary">{text}</p>;
  }

  return (
    <div className="mt-2 flex flex-col items-center gap-1.5">
      <p className="text-xs font-medium text-content">
        {t('binDesigner.findCause.found', { name })}
      </p>
      {variant.isVariant ? (
        // The parent's next save rewrites a variant's params, so a fix here would not last.
        <>
          <p className="text-xs text-content-secondary">
            {t('binDesigner.variants.lockedHere', { name: variant.parentName })}
          </p>
          <Button
            variant="secondary"
            onClick={() => void openParentDesign(variant.parentId)}
            className={BUTTON_CLASS}
          >
            {t('binDesigner.variants.openParent')}
          </Button>
        </>
      ) : (
        !variant.isLoading && (
          <Button variant="secondary" onClick={fix} className={BUTTON_CLASS}>
            {culprit.kind === 'pocket'
              ? t('binDesigner.findCause.hidePocket')
              : t('binDesigner.findCause.turnOff')}
          </Button>
        )
      )}
    </div>
  );
}
