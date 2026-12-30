import type { ReactNode } from 'react';
import { BAR_NEIGHBOR, BAR_ROOM } from './useLabelsFit';

interface PreviewBottomProps {
  /** What the model is doing, such as building. */
  readonly status?: ReactNode;
  /** Something to read, over the tools. */
  readonly notice?: ReactNode;
  readonly tools?: ReactNode;
  /** Goes under the view cube. */
  readonly corner?: ReactNode;
  /** A panel has the bottom, so what there is to read goes under the bar at the top. */
  readonly taken?: boolean;
}

/**
 * The bottom of a 3D preview. The tools are in the middle, or left of the corner
 * where there is no room beside it. In a narrow one the status is over them, in one
 * row. The message about the build (`role="status"`) goes last there, so what is
 * beside it stays in place as its text changes, and is cut short before it wraps.
 */
export function PreviewBottom({
  status,
  notice,
  tools,
  corner,
  taken = false,
}: PreviewBottomProps) {
  if (taken) {
    return (
      <>
        <div
          {...{ [BAR_ROOM]: '' }}
          className="pointer-events-none absolute inset-x-2 top-17 z-20 flex flex-col items-start gap-2 [:has([data-second-row])>&]:top-31"
        >
          {status}
          {notice}
        </div>
        <div className="pointer-events-none absolute bottom-2 right-2 z-20">{corner}</div>
      </>
    );
  }
  return (
    <div
      {...{ [BAR_ROOM]: '' }}
      className="@container pointer-events-none absolute inset-x-2 bottom-2 z-20"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] items-end gap-2">
        <div
          data-at-bottom=""
          className="col-start-1 row-start-2 flex flex-col items-start gap-1 justify-self-start @max-[720px]:col-span-3 @max-[720px]:row-start-1 @max-[720px]:w-0 @max-[720px]:min-w-full @max-[720px]:flex-row @max-[720px]:flex-wrap @max-[720px]:items-end @max-[720px]:[&>[role=status]]:order-last @max-[720px]:[&>[role=status]]:max-w-max @max-[720px]:[&>[role=status]]:grow @max-[720px]:[&>[role=status]]:basis-24"
        >
          {status}
        </div>
        <div className="col-start-2 row-start-2 flex min-w-0 flex-col items-center gap-2">
          {notice}
          {tools}
        </div>
        <div {...{ [BAR_NEIGHBOR]: '' }} className="col-start-3 row-start-2 justify-self-end">
          {corner}
        </div>
      </div>
    </div>
  );
}
