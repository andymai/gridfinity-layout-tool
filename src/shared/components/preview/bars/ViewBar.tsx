import { useCallback, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { useTranslation } from '@/i18n';
import {
  IconApart,
  IconCut,
  IconDisplay,
  IconFeatures,
  IconReset,
  IconSnow,
  IconViews,
} from '@/shared/components/preview/previewIcons';
import type { SnowControl } from '@/shared/components/preview/Snow';
import { cn } from '@/design-system/cn';
import type { ApartControl } from './apartControl';
import { canTakeApart } from './apartControl';
import { ApartMenu } from './ApartMenu';
import type { BarForm } from './BarButton';
import { BAR, BarButton } from './BarButton';
import { BarMenu, MenuButton, MenuPanel } from './BarMenu';
import type { DisplayControl } from './DisplayMenu';
import { DisplayMenu } from './DisplayMenu';
import { BAR_ROOM, useBarFit } from './useLabelsFit';
import type { ViewsControl } from './ViewsMenu';
import { ViewsMenu } from './ViewsMenu';

export interface FeatureListHandle {
  readonly open: () => void;
}

interface ViewBarProps {
  readonly views: ViewsControl;
  readonly cut: { readonly on: boolean; readonly panelOpen: boolean; readonly onPress: () => void };
  readonly display: DisplayControl;
  readonly apart: ApartControl;
  /** What the model has, in a list. */
  readonly features?: {
    readonly label: string;
    readonly list: (close: () => void) => ReactNode;
    readonly handle?: RefObject<FeatureListHandle | null>;
  };
  /** Null out of season, and absent where it never snows. */
  readonly snow?: SnowControl | null;
  /** Absent while the view is the one that the page opens with. */
  readonly onReset?: () => void;
  readonly isMobile: boolean;
  /** Off where there is no keyboard. */
  readonly showKeys: boolean;
}

/** What changes how a model looks and never the model: at the top right of a 3D preview. */
export function ViewBar({
  views,
  cut,
  display,
  apart,
  features,
  snow = null,
  onReset,
  isMobile,
  showKeys,
}: ViewBarProps) {
  const t = useTranslation();
  const hasApart = canTakeApart(apart);
  const [listOpen, setListOpen] = useState(false);
  const listButton = useRef<HTMLButtonElement>(null);
  const closeList = useCallback(() => setListOpen(false), []);
  if (listOpen && !features) setListOpen(false);
  useImperativeHandle(features?.handle, () => ({ open: () => setListOpen(true) }), []);
  // A phone has no tooltips, so there these two go to a row of their own before the labels go.
  const canMove = isMobile ? [onReset, features].filter(Boolean).length : 0;
  const steps = canMove + 1;
  const [bar, step] = useBarFit(
    [
      t('previewBar.views'),
      isMobile,
      hasApart,
      features?.label,
      onReset !== undefined,
      snow !== null,
    ].join('|'),
    steps
  );
  const labeled: BarForm = isMobile ? 'stacked' : 'inline';
  const form: BarForm = step < steps ? labeled : 'icon';
  const menu = { form, asSheet: isMobile };
  const resetBelow = onReset !== undefined && canMove > 0 && step > 0;
  const featuresBelow = features !== undefined && canMove > 0 && step >= canMove;
  const reset = (resetForm: BarForm) =>
    onReset && (
      <BarButton
        form={resetForm}
        icon={<IconReset />}
        label={t('previewBar.resetView')}
        {...(showKeys ? { tooltip: t('binDesigner.resetView') } : {})}
        onClick={onReset}
      />
    );
  const list = (listForm: BarForm) =>
    features && (
      <MenuButton
        ref={listButton}
        form={listForm}
        icon={<IconFeatures />}
        label={features.label}
        open={listOpen}
        onToggle={() => setListOpen((v) => !v)}
      />
    );
  return (
    <div
      {...{ [BAR_ROOM]: '' }}
      data-at-top=""
      className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-col items-end gap-2"
    >
      <div
        ref={bar}
        role="toolbar"
        aria-label={t('previewBar.viewTools')}
        className={`${BAR} pointer-events-auto`}
      >
        {onReset && !resetBelow && (
          <>
            {reset(form)}
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-stroke-subtle" />
          </>
        )}
        <BarMenu {...menu} icon={<IconViews />} label={t('previewBar.views')}>
          <ViewsMenu views={views} showKeys={showKeys} />
        </BarMenu>
        <BarButton
          form={form}
          icon={<IconCut />}
          label={t('previewCut.title')}
          {...(showKeys
            ? { tooltip: t('previewCut.tooltip', { key: SHORTCUTS.TOGGLE_CUT.toUpperCase() }) }
            : {})}
          tone={cut.on ? 'view' : 'off'}
          pressed={cut.on}
          expanded={cut.panelOpen}
          onClick={cut.onPress}
        />
        <BarMenu
          {...menu}
          icon={<IconDisplay />}
          label={t('previewBar.display')}
          inUse={display.look !== 'solid'}
        >
          <DisplayMenu display={display} />
        </BarMenu>
        {hasApart && (
          <BarMenu {...menu} icon={<IconApart />} label={t('previewBar.takeApart')}>
            <ApartMenu apart={apart} />
          </BarMenu>
        )}
        {snow && (
          <BarButton
            form={isMobile ? form : 'icon'}
            icon={<IconSnow />}
            label={t('previewSnow.title')}
            tooltip={t(snow.on ? 'previewSnow.turnOff' : 'previewSnow.turnOn')}
            tone={snow.on ? 'view' : 'off'}
            pressed={snow.on}
            onClick={snow.toggle}
          />
        )}
        {features && !featuresBelow && (
          <>
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-stroke-subtle" />
            {list(form)}
          </>
        )}
      </div>
      {(resetBelow || featuresBelow) && (
        <div data-second-row="" className={cn(BAR, 'pointer-events-auto p-0')}>
          {resetBelow && reset('inline')}
          {featuresBelow && list('inline')}
        </div>
      )}
      {features && listOpen && (
        <MenuPanel
          label={features.label}
          button={listButton}
          asSheet={isMobile}
          onClose={closeList}
        >
          {features.list}
        </MenuPanel>
      )}
    </div>
  );
}
