import { useCallback, useRef } from 'react';

const DOUBLE_PRESS_MS = 500;
const DOUBLE_PRESS_PX = 5;

export interface BoardPress {
  readonly button: number;
  readonly shiftKey: boolean;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
}

interface NotedPress {
  readonly x: number;
  readonly y: number;
  readonly time: number;
  readonly firstPressedId: string | null;
  pressedId: string | null;
}

export interface DoublePress {
  readonly notePress: (press: BoardPress) => void;
  readonly noteRelease: (release: BoardPress) => void;
  readonly selectPressed: (id: string, additive: boolean) => void;
  readonly openFirstPressed: () => boolean;
}

const isNear = (press: BoardPress, noted: NotedPress): boolean =>
  Math.hypot(press.clientX - noted.x, press.clientY - noted.y) <= DOUBLE_PRESS_PX;

export function useDoublePress(
  onSelect: (id: string, additive: boolean) => void,
  onOpen: (id: string) => void
): DoublePress {
  const pressRef = useRef<NotedPress | null>(null);

  const notePress = useCallback((press: BoardPress) => {
    if (press.button !== 0 || press.shiftKey) {
      pressRef.current = null;
      return;
    }
    const last = pressRef.current;
    const repeats =
      last !== null && press.timeStamp - last.time <= DOUBLE_PRESS_MS && isNear(press, last);
    pressRef.current = {
      x: press.clientX,
      y: press.clientY,
      time: press.timeStamp,
      firstPressedId: repeats ? last.pressedId : null,
      pressedId: null,
    };
  }, []);

  const noteRelease = useCallback((release: BoardPress) => {
    if (pressRef.current && !isNear(release, pressRef.current)) pressRef.current = null;
  }, []);

  const selectPressed = useCallback(
    (id: string, additive: boolean) => {
      const press = pressRef.current;
      if (press && press.firstPressedId === null) press.pressedId = id;
      onSelect(id, additive);
    },
    [onSelect]
  );

  const openFirstPressed = useCallback((): boolean => {
    const id = pressRef.current?.firstPressedId ?? null;
    if (id === null) return false;
    onOpen(id);
    return true;
  }, [onOpen]);

  return { notePress, noteRelease, selectPressed, openFirstPressed };
}
