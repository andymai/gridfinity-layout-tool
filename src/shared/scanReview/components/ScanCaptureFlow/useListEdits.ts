import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { toolLengthReference, type SceneReference } from '@/shared/scanTrace';
import type { CardSizeMm } from '../../cardSize';
import type { PaperChoice } from '../../paperChoice';
import { shownShapes, withoutShape } from '../../scanFlow';
import { busy, shownScene, snapshotOf, type Status } from './scanStatus';

/**
 * The review's edits from its tool list. `index` counts the tools on screen,
 * judged as the list judges them.
 */
export function useListEdits(
  setStatus: Dispatch<SetStateAction<Status>>,
  cardSize: CardSizeMm,
  keepHoles: boolean,
  paper: PaperChoice | null
) {
  const remove = useCallback(
    (index: number) => {
      setStatus((prev) => {
        if (prev.kind !== 'review' || busy(prev)) return prev;
        const rectified = shownScene(prev, cardSize);
        const listed = shownShapes(rectified.shapes, keepHoles, rectified.units);
        const at = listed.at(index);
        const gone = at && prev.scene.shapes[at.index];
        if (listed.length < 2 || !gone) return prev;
        return {
          ...prev,
          scene: { ...prev.scene, shapes: withoutShape(prev.scene.shapes, gone) },
          previous: snapshotOf(prev, paper),
        };
      });
    },
    [setStatus, keepHoles, cardSize, paper]
  );

  // The reader knows how long one tool is: a ruler along it sizes every tool.
  const setLength = useCallback(
    (index: number, lengthMm: number) => {
      setStatus((prev) => {
        if (prev.kind !== 'review' || busy(prev)) return prev;
        const rectified = shownScene(prev, cardSize);
        const at = shownShapes(rectified.shapes, keepHoles, rectified.units).at(index);
        const tool = at && prev.scene.shapes[at.index];
        const scale = tool && toolLengthReference(tool.imagePoints, lengthMm);
        return scale ? { ...prev, scale, previous: snapshotOf(prev, paper, 'scale') } : prev;
      });
    },
    [setStatus, keepHoles, cardSize, paper]
  );

  // A scale that the reader took, such as the tape an AI trace read.
  const setScale = useCallback(
    (scale: SceneReference) => {
      setStatus((prev) =>
        prev.kind !== 'review' || busy(prev)
          ? prev
          : { ...prev, scale, previous: snapshotOf(prev, paper, 'scale') }
      );
    },
    [setStatus, paper]
  );

  return { remove, setLength, setScale };
}
