import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';

/** Faster than anyone turns a model to look at it. */
const FAST_RAD_PER_S = 4.2;
const LASTS_S = 0.14;

/** Tells on each frame whether someone turns the view hard enough to shake it. */
export function useShake(): (seconds: number) => boolean {
  const controls = useThree((s) => s.controls) as OrbitControlsType | null;
  const camera = useThree((s) => s.camera);
  const turn = useRef({ held: false, fastFor: 0, from: new Vector3(), now: new Vector3() });

  useEffect(() => {
    if (!controls) return;
    const state = turn.current;
    const start = (): void => {
      Object.assign(state, { held: true, fastFor: 0 });
      state.from.subVectors(camera.position, controls.target);
    };
    const end = (): void => {
      state.held = false;
    };
    controls.addEventListener('start', start);
    controls.addEventListener('end', end);
    return () => {
      controls.removeEventListener('start', start);
      controls.removeEventListener('end', end);
      end();
    };
  }, [controls, camera]);

  return (seconds) => {
    const state = turn.current;
    // A preset or the view cube also turns the view, but nobody holds it then.
    if (!state.held || !controls || seconds <= 0) return false;
    state.now.subVectors(camera.position, controls.target);
    const fast = state.now.angleTo(state.from) / seconds > FAST_RAD_PER_S;
    state.from.copy(state.now);
    state.fastFor = fast ? state.fastFor + seconds : Math.max(0, state.fastFor - seconds / 2);
    if (state.fastFor < LASTS_S) return false;
    state.fastFor = 0;
    return true;
  };
}
