import { SHORTCUTS } from '@/core/constants';
import { Button, Kbd } from '@/design-system';
import { useTranslation } from '@/i18n';
import { PRESET_KEYS } from '@/shared/components/preview/previewKeys';
import type { CameraPreset, CameraView } from '@/shared/utils/cameraPresets';
import { SwitchRow } from './SwitchRow';

export interface ViewsControl {
  readonly active: CameraPreset | null;
  readonly onPreset: (preset: CameraPreset) => void;
  /** Turns to a side that has no key of its own. */
  readonly onSide: (view: CameraView) => void;
  readonly onFit: () => void;
  readonly perspective: boolean;
  readonly onTogglePerspective: () => void;
}

interface NamedView {
  readonly labelKey: string;
  readonly view: CameraView;
}

const VIEWS: readonly NamedView[] = [
  { labelKey: 'workshop.cube.front', view: 'front' },
  { labelKey: 'workshop.cube.back', view: [0, 1, 0] },
  { labelKey: 'workshop.cube.right', view: 'side' },
  { labelKey: 'workshop.cube.left', view: [-1, 0, 0] },
  { labelKey: 'workshop.cube.top', view: 'top' },
  // Straight below, "up" needs a side to face.
  { labelKey: 'workshop.cube.bottom', view: [0, -0.01, -1] },
  { labelKey: 'previewBar.corner', view: 'isometric' },
];

const ENTRY =
  'h-8 justify-between px-2 text-xs font-medium text-content-secondary hover:text-content pointer-coarse:min-h-[44px]';

/** Every side that the view cube has, for the keyboard and for screens without the cube. */
export function ViewsMenu({
  views: { active, onPreset, onSide, onFit, perspective, onTogglePerspective },
  showKeys,
}: {
  readonly views: ViewsControl;
  readonly showKeys: boolean;
}) {
  const t = useTranslation();
  const entry = (label: string, key: string | null, on: boolean | undefined, go: () => void) => (
    <Button
      key={label}
      variant="ghost"
      size="sm"
      touchTarget={false}
      className={`${ENTRY} ${on ? 'bg-content/10 text-content' : ''}`}
      aria-pressed={on}
      onClick={go}
    >
      {label}
      {showKeys && key && <Kbd>{key}</Kbd>}
    </Button>
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-1">
        {VIEWS.map(({ labelKey, view }) =>
          typeof view === 'string'
            ? entry(t(labelKey), PRESET_KEYS[view], active === view, () => onPreset(view))
            : entry(t(labelKey), null, undefined, () => onSide(view))
        )}
        {entry(
          t('binDesigner.cutoutEditor.fitToView'),
          SHORTCUTS.FIT_VIEW.toUpperCase(),
          undefined,
          onFit
        )}
      </div>
      <div className="border-t border-stroke-subtle pt-2">
        <SwitchRow
          label={t('binDesigner.projectionPerspective')}
          checked={perspective}
          onChange={onTogglePerspective}
          {...(showKeys ? { shortcut: SHORTCUTS.TOGGLE_PROJECTION.toUpperCase() } : {})}
        />
      </div>
    </>
  );
}
