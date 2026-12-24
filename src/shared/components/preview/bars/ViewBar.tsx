import type { ReactNode } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { useTranslation } from '@/i18n';
import {
  IconApart,
  IconCut,
  IconDisplay,
  IconFeatures,
  IconReset,
  IconViews,
} from '@/shared/components/preview/previewIcons';
import type { ApartControl } from './apartControl';
import { canTakeApart } from './apartControl';
import { ApartMenu } from './ApartMenu';
import type { BarForm } from './BarButton';
import { BAR, BarButton } from './BarButton';
import { BarMenu } from './BarMenu';
import type { DisplayControl } from './DisplayMenu';
import { DisplayMenu } from './DisplayMenu';
import { BAR_ROOM, useLabelsFit } from './useLabelsFit';
import type { ViewsControl } from './ViewsMenu';
import { ViewsMenu } from './ViewsMenu';

interface ViewBarProps {
  readonly views: ViewsControl;
  readonly cut: { readonly on: boolean; readonly panelOpen: boolean; readonly onPress: () => void };
  readonly display: DisplayControl;
  readonly apart: ApartControl;
  /** What the model has, in a list. */
  readonly features?: {
    readonly label: string;
    readonly list: (close: () => void) => ReactNode;
  };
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
  onReset,
  isMobile,
  showKeys,
}: ViewBarProps) {
  const t = useTranslation();
  const hasApart = canTakeApart(apart);
  const [bar, labelsFit] = useLabelsFit(
    [t('previewBar.views'), isMobile, hasApart, features?.label, onReset !== undefined].join('|')
  );
  const labeled: BarForm = isMobile ? 'stacked' : 'inline';
  const form: BarForm = labelsFit ? labeled : 'icon';
  const menu = { form, asSheet: isMobile };
  return (
    <div
      {...{ [BAR_ROOM]: '' }}
      data-at-top=""
      className="pointer-events-none absolute inset-x-2 top-2 z-20 flex justify-end"
    >
      <div
        ref={bar}
        role="toolbar"
        aria-label={t('previewBar.viewTools')}
        className={`${BAR} pointer-events-auto`}
      >
        {onReset && (
          <>
            <BarButton
              form={form}
              icon={<IconReset />}
              label={t('previewBar.resetView')}
              {...(showKeys ? { tooltip: t('binDesigner.resetView') } : {})}
              onClick={onReset}
            />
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
        {features && (
          <>
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-stroke-subtle" />
            <BarMenu {...menu} icon={<IconFeatures />} label={features.label}>
              {features.list}
            </BarMenu>
          </>
        )}
      </div>
    </div>
  );
}
