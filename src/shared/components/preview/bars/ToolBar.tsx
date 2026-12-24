import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import type { BarForm } from './BarButton';
import { BAR, BarButton } from './BarButton';
import { useLabelsFit } from './useLabelsFit';

export interface PreviewTool {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  /** What a click on the model does now. Absent on a button that only opens something. */
  readonly active?: boolean;
  readonly onPress: () => void;
}

interface ToolBarProps {
  readonly tools: readonly PreviewTool[];
  readonly isMobile: boolean;
  /** In a narrow view the bar of the selected part has this place. */
  readonly givesWay: boolean;
  /** The bar of the tool in use, in place of the tools. */
  readonly children?: ReactNode;
}

/** What a click on the model does: at the bottom of a 3D preview, in the middle. */
export function ToolBar({ tools, isMobile, givesWay, children }: ToolBarProps) {
  const t = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const inUse = Boolean(children);
  const [row, labelsFit] = useLabelsFit([isMobile, ...tools.map(({ label }) => label)].join('|'));
  const labeled: BarForm = isMobile ? 'stacked' : 'inline';

  // The button that was pressed goes with its bar, and the keyboard goes on in the new one.
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    if (bar.current?.contains(document.activeElement)) return;
    bar.current
      ?.querySelector<HTMLElement>('button[aria-pressed="true"], button')
      ?.focus({ preventScroll: true });
  }, [inUse]);

  return (
    <div
      ref={bar}
      data-at-bottom=""
      // As narrow as where the bar of a part stops standing beside it (`placeBeside`).
      className={`pointer-events-auto max-w-full ${givesWay ? '@max-[464px]:hidden' : ''}`}
      onClickCapture={() => {
        pressed.current = true;
      }}
    >
      {inUse ? (
        <div className={`${BAR} max-w-full text-xs text-content`}>{children}</div>
      ) : (
        <div ref={row} role="toolbar" aria-label={t('previewBar.tools')} className={BAR}>
          {tools.map(({ id, label, icon, active, onPress }) => (
            <BarButton
              key={id}
              form={labelsFit ? labeled : 'icon'}
              icon={icon}
              label={label}
              tone={active ? 'tool' : 'off'}
              {...(active === undefined ? {} : { pressed: active })}
              onClick={onPress}
            />
          ))}
        </div>
      )}
    </div>
  );
}
