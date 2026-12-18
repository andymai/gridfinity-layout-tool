import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import { ExperimentalBadge } from '@/shared/components/ExperimentalBadge/ExperimentalBadge';
import { raisedShapesFloor } from '@/shared/utils/raisedShapes';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { WorkspaceLaunchButton } from './WorkspaceLaunchButton';

function RaisedShapesIcon() {
  return (
    <svg
      className="h-6 w-6 text-accent/70"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <path d="M3 19 h18" />
      <path
        d="M6 19 v-8 a2 2 0 0 1 4 0 v8 z M14 19 v-12 a2 2 0 0 1 4 0 v12 z"
        fill="currentColor"
        opacity="0.4"
        stroke="none"
      />
    </svg>
  );
}

export function RaisedShapesLauncher() {
  const { params, setCutoutEditorOpen } = useDesignerStore(
    useShallow((s) => ({ params: s.params, setCutoutEditorOpen: s.setCutoutEditorOpen }))
  );
  const { isDesktop } = useResponsive();
  const t = useTranslation();
  const title = t('binDesigner.raisedShapes.title');
  // The page shows the editor on desktop only. A launcher that opens nothing
  // would also leave the cutout target on the raised list for the phone panel.
  const lock = !raisedShapesFloor(params)
    ? t('binDesigner.raisedShapes.noFloor')
    : isDesktop
      ? undefined
      : t('binDesigner.cutoutDesktopOnly');

  if (lock !== undefined) {
    return (
      <div className="w-full rounded-lg border border-stroke-subtle bg-surface/40 p-3 text-left opacity-70">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-content-secondary">
          {title}
          <ExperimentalBadge />
        </span>
        <p className="mt-0.5 text-micro leading-relaxed text-content-tertiary">{lock}</p>
      </div>
    );
  }

  return (
    <WorkspaceLaunchButton
      illustration={<RaisedShapesIcon />}
      title={title}
      subtitle={t('binDesigner.raisedShapes.subtitle')}
      badge={<ExperimentalBadge />}
      onClick={() => setCutoutEditorOpen(true, 'raised')}
    />
  );
}
