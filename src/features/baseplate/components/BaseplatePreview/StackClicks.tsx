import { useMemo } from 'react';
import type { RefObject } from 'react';
import type { Object3D } from 'three';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { pickModel } from '@/shared/components/preview/measure/measureModel';
import type { Picks } from '@/shared/components/preview/parts/usePickPointer';
import { usePickPointer } from '@/shared/components/preview/parts/usePickPointer';

const nothing = (): null => null;

interface StackClicksProps {
  readonly modelRef: RefObject<Object3D | null>;
  readonly cut: CutPlaneEquation | null;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube: boolean;
  /** A click on the stack, in px of the window. */
  readonly onStack: (x: number, y: number) => void;
}

/** Hears clicks on stacked plates, which have no parts to select. */
export function StackClicks({ modelRef, cut, viewCube, onStack }: StackClicksProps) {
  const picks = useMemo<Picks>(
    () => ({
      ...{ hover: nothing, selected: nothing, select: nothing },
      missed: ({ clientX: x, clientY: y }, aim) => {
        if (!modelRef.current || !pickModel(modelRef.current, aim(x, y), cut)) return;
        trackViewToolUsed('baseplate', 'pick_hint');
        onStack(x, y);
      },
    }),
    [modelRef, cut, onStack]
  );
  usePickPointer({ keyAt: nothing, picks, viewCube, onPoint: nothing });
  return null;
}
