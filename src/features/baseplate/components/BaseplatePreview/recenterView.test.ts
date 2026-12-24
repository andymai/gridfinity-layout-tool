import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { recenterView } from './recenterView';

const FROM = new Vector3(0, 0, 10);
const TO = new Vector3(0, 0, 14);

function viewAt(target: Vector3) {
  const object = new PerspectiveCamera();
  object.position.set(target.x, target.y - 100, target.z + 50);
  return { target, object, update: vi.fn() };
}

describe('recenterView', () => {
  it('stays on the middle of a plate or stack', () => {
    const view = viewAt(FROM.clone());
    recenterView(view, FROM, TO);
    expect(view.target.toArray()).toEqual([0, 0, 14]);
    expect(view.object.position.toArray()).toEqual([0, -100, 60]);
    expect(view.update).toHaveBeenCalledOnce();
  });

  it('stays on a cut that is right above or below the middle', () => {
    const view = viewAt(new Vector3(0, 0, 3));
    recenterView(view, FROM, FROM);
    expect(view.target.toArray()).toEqual([0, 0, 3]);
    recenterView(view, FROM, TO);
    expect(view.target.toArray()).toEqual([0, 0, 7]);
    expect(view.object.position.toArray()).toEqual([0, -100, 57]);
  });

  it('only follows the height while the view is on another place', () => {
    const view = viewAt(new Vector3(42, 80, 12));
    recenterView(view, FROM, TO);
    expect(view.target.toArray()).toEqual([42, 80, 16]);
    expect(view.object.position.toArray()).toEqual([42, -20, 66]);
  });
});
