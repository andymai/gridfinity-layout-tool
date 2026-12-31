import { useEffect, useRef, useState } from 'react';
import { Spinner, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ImageDataLike, Point, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanOverlay } from '../ScanOverlay';
import { ServerTraceLayer } from '../ServerTraceLayer';
import type { SharpenState } from '../../useServerSharpen';

export interface ScanPhotoTrace {
  readonly scene: SceneTrace;
  readonly shapes: readonly SceneShape[];
  readonly keepHoles: boolean;
  readonly onServer: boolean;
  readonly redrawing: boolean;
  /** The listed tool the reader points at. */
  readonly pointed?: number | null;
}

interface ScanPhotoProps {
  readonly photoUrl: string;
  readonly image: ImageDataLike;
  readonly sharpen: SharpenState;
  /** The trace to draw; null while only the server traces the photo. */
  readonly trace: ScanPhotoTrace | null;
  /** Where the reader tapped, as a share of the photo's width and height. A tap does nothing without it. */
  readonly onTap?: (seed: Point) => void;
  /** The marks of a tape that an AI trace read, while the reader is asked about them. */
  readonly marks?: readonly [Point, Point] | null;
}

/** The scan's photo with its outlines and the server's live trace. */
export function ScanPhoto({ photoUrl, image, sharpen, trace, onTap, marks }: ScanPhotoProps) {
  const t = useTranslation();
  const box = useRef<HTMLDivElement | null>(null);
  const area = useRef<HTMLDivElement | null>(null);
  // The largest box of the photo's shape that the area holds, so the overlay stays on the photo at any height.
  const [fit, setFit] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const { clientWidth, clientHeight } = el;
      if (clientWidth === 0 || clientHeight === 0) return setFit(null);
      const scale = Math.min(clientWidth / image.width, clientHeight / image.height);
      setFit({
        width: Math.floor(image.width * scale),
        height: Math.floor(image.height * scale),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [image.width, image.height]);

  const tap = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect();
    if (!onTap || !rect || rect.width === 0 || rect.height === 0) return;
    onTap({ x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height });
  };
  const reference = trace?.scene.reference;

  return (
    <div ref={area} className="flex min-h-0 w-full flex-1 items-center justify-center">
      <div
        ref={box}
        onPointerDown={onTap ? tap : undefined}
        style={fit ?? undefined}
        className={cn(
          'relative shrink-0 overflow-hidden rounded-xl border border-stroke',
          !fit && 'w-full',
          onTap && 'cursor-pointer'
        )}
      >
        <img
          src={photoUrl}
          alt={t('scan.photoAlt')}
          className="block h-auto w-full select-none"
          draggable={false}
        />
        {trace && (
          <ScanOverlay
            image={image}
            scene={trace.scene}
            shapes={trace.shapes}
            keepHoles={trace.keepHoles}
            side={trace.onServer ? 'server' : 'device'}
            sheet={reference?.kind === 'paper' ? reference.paper.corners : undefined}
            pointed={trace.pointed}
          />
        )}
        <ServerTraceLayer width={image.width} height={image.height} state={sharpen} marks={marks} />
        {trace?.redrawing && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/40">
            <Spinner size="sm" label={t('common.loading')} />
          </div>
        )}
      </div>
    </div>
  );
}
