import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { Mesh, Object3D } from 'three';
import { THREE_COLORS } from '@/shared/hooks/useThreeColors';
import { shownModel } from '../cutView/shownModel';
import { isPartOfViewAid, isFadingOut } from '../cutView/viewAids';
import { usePreviewColors } from '../usePreviewColors';
import { settleSnow } from './settleSnow';
import { onShakeSnow } from './shakeSnow';
import { SnowCover } from './snowCover';
import { SnowCoverContext, useSnowCover } from './snowCoverContext';
import { SnowScene } from './snowScene';
import { useShake } from './useShake';
import { useSnowball } from './useSnowball';

const FRAME_MS = 33;
/** So that time goes on from where it stopped after a pause. */
const LONGEST_STEP_S = 0.1;
/** Snow that nobody watches is work for nothing. */
const IDLE_MS = 120_000;
/** The model has to stand still this long before snow is worked out for it. */
const STILL_MS = 1200;
/** A frame that is later than this, again and again, means that the device cannot keep up. */
const LATE_MS = 50;
const LATE_FRAMES = 40;
/** It could also be a busy moment, so it snows again after a rest. Each rest is longer. */
const REST_MS = 60_000;
const REST_GROWS = 4;
const FLAKES = { desktop: 1000, phone: 450 } as const;

interface SnowProps {
  readonly modelRef: RefObject<Object3D | null>;
  readonly isMobile: boolean;
  /** Off while a tool or another look needs the bare model, which hides the snow on it. */
  readonly settles: boolean;
  /** Whether a drag on settled snow throws it. Off where a drag has to turn the view. */
  readonly throws: boolean;
  /** The cube is in its corner, and drags there are its own. */
  readonly viewCube: boolean;
}

const solidsOf = (model: Object3D | null): readonly Mesh[] =>
  model ? shownModel(model).solids.filter((o) => !isFadingOut(o) && !isPartOfViewAid(o)) : [];

/** Changes when a solid is replaced or moves. */
const signOf = (solids: readonly Mesh[]): string =>
  solids
    .map(({ geometry, matrixWorld }) => [
      geometry.uuid,
      ...matrixWorld.elements.map((n) => n.toFixed(2)),
    ])
    .join('|');

const corner = new Vector3();

/** The triangles of the model where they are drawn, and the height of its top. */
function trianglesOf(solids: readonly Mesh[]): [Float32Array<ArrayBuffer>, number] {
  const counts = solids.map(({ geometry: g }) => (g.index ?? g.attributes.position).count);
  const positions = new Float32Array(3 * counts.reduce((sum, count) => sum + count, 0));
  let at = 0;
  let topZ = 0;
  solids.forEach(({ geometry, matrixWorld }, s) => {
    const { position } = geometry.attributes;
    for (let i = 0; i < counts[s]; i++) {
      corner.fromBufferAttribute(position, geometry.index ? geometry.index.getX(i) : i);
      corner.applyMatrix4(matrixWorld).toArray(positions, at);
      topZ = Math.max(topZ, corner.z);
      at += 3;
    }
  });
  return [positions, topZ];
}

/** Joins the snow of a preview with the parts that lie under it. */
export function SnowCoverScope({ children }: { readonly children: ReactNode }) {
  const [cover] = useState(() => new SnowCover());
  return <SnowCoverContext value={cover}>{children}</SnowCoverContext>;
}

export function Snow({ modelRef, isMobile, settles, throws, viewCube }: SnowProps) {
  const { invalidate, gl } = useThree();
  const { labelColor } = usePreviewColors();
  const tone = labelColor === THREE_COLORS.dark.labelColor ? 'dark' : 'light';
  const shared = useSnowCover();
  const cover = useMemo(() => shared ?? new SnowCover(), [shared]);
  const scene = useMemo(
    () => new SnowScene(isMobile ? FLAKES.phone : FLAKES.desktop, cover),
    [isMobile, cover]
  );
  useSnowball({ balls: scene.balls, cover, modelRef, enabled: throws && settles, viewCube });
  const isShaken = useShake();
  const run = useRef({
    timer: 0,
    due: 0,
    late: 0,
    restMs: REST_MS,
    restsUntil: 0,
    lastInput: 0,
    sign: '',
    changedAt: 0,
    waits: false,
    shakeAsked: false,
    stop: (): void => undefined,
  });

  useEffect(() => {
    scene.setTone(tone);
    invalidate();
  }, [scene, tone, invalidate]);

  useEffect(() => {
    const state = run.current;
    const wake = (): void => {
      const slept = performance.now() - state.lastInput > IDLE_MS;
      state.lastInput = performance.now();
      if (slept) invalidate();
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const type of events) window.addEventListener(type, wake, { passive: true });
    return () => {
      for (const type of events) window.removeEventListener(type, wake);
      clearTimeout(state.timer);
      state.stop();
      state.sign = '';
      scene.dispose();
    };
  }, [scene, invalidate]);

  useEffect(
    () =>
      onShakeSnow(() => {
        run.current.shakeAsked = true;
        invalidate();
      }),
    [invalidate]
  );

  useFrame((_, delta) => {
    const state = run.current;
    const now = performance.now();
    // While the flakes rest, late frames say nothing about them.
    if (state.due > 0 && now >= state.restsUntil) {
      const late = now - state.due > LATE_MS;
      state.late = late ? state.late + 1 : Math.max(0, state.late - 1);
      if (state.late >= LATE_FRAMES) {
        state.late = 0;
        state.restsUntil = now + state.restMs;
        state.restMs *= REST_GROWS;
      }
    }
    state.due = 0;
    scene.showSettled(settles);
    const solids = solidsOf(modelRef.current);
    const sign = signOf(solids);
    if (sign !== state.sign) {
      state.stop();
      state.sign = sign;
      state.changedAt = now;
      state.waits = sign !== '';
      scene.clear();
    } else if (state.waits && now - state.changedAt > STILL_MS) {
      state.waits = false;
      const [positions, topZ] = trianglesOf(solids);
      state.stop = settleSnow(positions, (field) => {
        scene.settleOn(field, topZ);
        invalidate();
      });
    }
    // A device that cannot keep up only gets the shakes that its user makes.
    const asked = state.shakeAsked && now >= state.restsUntil;
    state.shakeAsked = false;
    if (isShaken(delta) || asked) scene.shake();
    scene.setPixels(gl.domElement.height);
    const falls = now >= state.restsUntil && now - state.lastInput < IDLE_MS;
    const goesOn = scene.advance(Math.min(delta, LONGEST_STEP_S), falls);
    clearTimeout(state.timer);
    if (!goesOn && !state.waits) {
      const rest = state.restsUntil - now;
      if (rest > 0) state.timer = window.setTimeout(invalidate, rest);
      return;
    }
    if (scene.balls.flies) {
      invalidate();
      return;
    }
    // A busy page is late to run the timer as well, so this counts from now.
    state.due = now + FRAME_MS;
    state.timer = window.setTimeout(invalidate, FRAME_MS);
  });

  return <primitive object={scene.group} />;
}
