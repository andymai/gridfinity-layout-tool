import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { Button } from '@/design-system';
import { cn } from '@/design-system/cn';
import { ChevronDownIcon } from '@/design-system/Icon';
import { useVariantContext } from '@/features/bin-designer/hooks/useVariantContext';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import type { BinFeature, MissingFeature } from '@/features/bin-designer/utils/binFeatures';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { binFeatures } from '@/features/bin-designer/utils/binFeatures';
import { offerUndo } from '@/features/bin-designer/utils/offerUndo';
import { listedPartName } from '@/features/bin-designer/utils/partName';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { useTranslation } from '@/i18n';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';

interface BinFeatureListProps {
  /** Off while the bin shows in pieces, which can't light up a part. */
  readonly lightsParts: boolean;
  /** Measure and Recolor have the clicks on the bin, and a selected part needs them. */
  readonly onEndTool: () => void;
  /** Given where the list covers the settings, to make way once a row leads there. */
  readonly onLeave: (() => void) | null;
}

const ROW =
  'h-auto min-h-8 w-full justify-between gap-3 rounded-md px-2 py-1 text-left text-xs font-medium pointer-coarse:min-h-[44px]';
const TONES = {
  off: 'text-content hover:bg-surface-hover',
  selected: 'bg-info-muted text-info-strong hover:bg-info-muted hover:text-info-strong',
} as const;

/** What the bin has, to find it on the model or in the settings, and what it could have. */
export function BinFeatureList({ lightsParts, onEndTool, onLeave }: BinFeatureListProps) {
  const t = useTranslation();
  const getDisplayed = useGetDisplayed();
  const { params, designId, shapeEditorOpen, selectedKey, setSelected, setHovered } =
    useDisplayedDesigner(
      useShallow((s) => ({
        params: s.params,
        designId: s.currentDesignId,
        shapeEditorOpen: s.ui.shapeEditorOpen,
        selectedKey: s.ui.selectedPartKey,
        setSelected: s.setSelectedPartKey,
        setHovered: s.setHoveredPartKey,
      }))
    );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const variant = useVariantContext(designId);
  const hasTraySettings = useFeatureFlag('sliding_tray');
  const facts = useMemo(
    () => ({ nozzleSizeMm, shapeEditorOpen, hasTraySettings }),
    [nozzleSizeMm, shapeEditorOpen, hasTraySettings]
  );
  const { on, off } = useMemo(() => binFeatures(params, t, facts), [params, t, facts]);
  const [openId, setOpenId] = useState(
    () => on.find(({ parts }) => parts.some(({ key }) => key === selectedKey))?.id ?? null
  );

  useEffect(() => {
    trackBinTool('features');
    return () => setHovered(null);
  }, [setHovered]);

  // The row of an added feature goes from one list to the other, and the keyboard with it.
  const list = useRef<HTMLDivElement>(null);
  const addedId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (addedId.current === null) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-feature]') ?? [];
    const row = [...rows].find(({ dataset }) => dataset.feature === addedId.current);
    if (!row) return;
    addedId.current = null;
    row.focus();
  });

  const select = (part: BinPart): void => {
    onEndTool();
    setSelected(part.key);
  };
  const press = (part: BinPart): void => {
    if (part.key === selectedKey) {
      setSelected(null);
      return;
    }
    select(part);
    onLeave?.();
  };
  const open = ({ id, controlId, parts }: BinFeature): void => {
    if (lightsParts && parts.length === 1) {
      press(parts[0]);
    } else if (lightsParts && parts.length > 1) {
      setOpenId(openId === id ? null : id);
    } else {
      jumpToDesignerControl(controlId);
      onLeave?.();
    }
  };
  const add = ({ id, name, controlId, add: addTo }: MissingFeature): void => {
    addTo(getDisplayed());
    const added = binFeatures(getDisplayed().params, t, facts).on.find((row) => row.id === id);
    // Undo would take back the edit before this one.
    if (!added) return;
    addedId.current = id;
    offerUndo(t('binDesigner.features.added', { name }), t('common.undo'));
    if (lightsParts && added.parts.length === 1) {
      select(added.parts[0]);
      return;
    }
    if (added.parts.length > 1) setOpenId(id);
    jumpToDesignerControl(controlId, undefined, { focus: false });
  };
  const lights = ({ key }: BinPart) => ({
    onPointerEnter: () => setHovered(key),
    onPointerLeave: () => setHovered(null),
    // The menu gives its first row the focus as it opens, also after a click.
    onFocus: ({ currentTarget }: FocusEvent) => {
      if (currentTarget.matches(':focus-visible')) setHovered(key);
    },
    onBlur: () => setHovered(null),
  });
  const toneOf = (part: BinPart): string => (part.key === selectedKey ? TONES.selected : TONES.off);

  return (
    <div ref={list} className="space-y-3">
      <section aria-label={t('binDesigner.features.on')}>
        <h3 className="mb-1 text-label text-content-tertiary">{t('binDesigner.features.on')}</h3>
        <ul className="-mx-2">
          {on.map((feature) => {
            const { id, name, parts, lock } = feature;
            const only = lightsParts && parts.length === 1 ? parts[0] : null;
            const opens = lightsParts && parts.length > 1;
            const isOpen = opens && openId === id;
            return (
              <li key={id}>
                <Button
                  variant="ghost"
                  size="sm"
                  touchTarget={false}
                  data-feature={id}
                  className={cn(ROW, only ? toneOf(only) : TONES.off)}
                  aria-pressed={only ? only.key === selectedKey : undefined}
                  aria-expanded={opens ? isOpen : undefined}
                  onClick={() => open(feature)}
                  {...(only ? lights(only) : {})}
                >
                  <span className="min-w-0">
                    {name}
                    {lock && <Reason>{lock}</Reason>}
                  </span>
                  {opens && (
                    <span className="flex shrink-0 items-center gap-1.5 text-content-secondary">
                      <span className="tabular-nums">{parts.length}</span>
                      <ChevronDownIcon size="xs" className={isOpen ? 'rotate-180' : ''} />
                    </span>
                  )}
                </Button>
                {isOpen && (
                  <ul className="mb-1 ml-3 border-l border-stroke-subtle pl-1">
                    {parts.map((part) => (
                      <li key={part.key}>
                        <Button
                          variant="ghost"
                          size="sm"
                          touchTarget={false}
                          className={cn(ROW, 'font-normal', toneOf(part))}
                          aria-pressed={part.key === selectedKey}
                          onClick={() => press(part)}
                          {...lights(part)}
                        >
                          {listedPartName(part, params, t)}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {variant.isVariant ? (
        <p className="text-label text-content-tertiary">
          {t('binDesigner.variants.lockedHere', { name: variant.parentName })}
        </p>
      ) : (
        !variant.isLoading &&
        off.length > 0 && (
          <section aria-label={t('binDesigner.features.off')}>
            <h3 className="mb-1 text-label text-content-tertiary">
              {t('binDesigner.features.off')}
            </h3>
            <ul>
              {off.map((feature) => (
                <li
                  key={feature.id}
                  className="flex min-h-8 items-center justify-between gap-3 py-0.5 text-xs text-content-secondary"
                >
                  <span className="min-w-0">
                    {feature.name}
                    {feature.lock && <Reason>{feature.lock}</Reason>}
                  </span>
                  {!feature.lock && (
                    <Button
                      variant="secondary"
                      size="sm"
                      touchTarget={false}
                      className="h-6 shrink-0 px-2 text-label pointer-coarse:min-h-[44px] pointer-coarse:px-3"
                      aria-label={t('binDesigner.features.add', { name: feature.name })}
                      onClick={() => add(feature)}
                    >
                      {t('common.add')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      )}
    </div>
  );
}

function Reason({ children }: { readonly children: string }) {
  return (
    <span className="block whitespace-normal text-label font-normal text-content-tertiary">
      {children}
    </span>
  );
}
