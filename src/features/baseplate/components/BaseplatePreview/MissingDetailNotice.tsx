import { useTranslation } from '@/i18n';
import { lacksPopOutHoles } from '../../hooks/generationMeshEntries';
import { useShownPlateParams } from '../../hooks/useShownPlateParams';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';

/** Stays up while a plate whose exact build failed is drawn without its pop-out holes. */
export function MissingDetailNotice() {
  const t = useTranslation();
  const params = useShownPlateParams();
  const isShown = useBaseplatePageStore(
    (s) => s.keptFailure !== null && lacksPopOutHoles(s, params)
  );
  if (!isShown) return null;
  return (
    <p
      className="rounded-lg border border-stroke bg-surface-elevated/95 px-3 py-2 text-label text-content-secondary shadow-lg"
      role="status"
    >
      {t('baseplate.previewWithoutPopOut')}
    </p>
  );
}
