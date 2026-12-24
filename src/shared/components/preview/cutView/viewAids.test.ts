import { expect, it } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, Scene } from 'three';
import type { Object3D, WebGLRenderer } from 'three';
import { IN_PICTURES, inPicturesAt, traverseModel, VIEW_AID, withWholeModel } from './viewAids';

function sceneWithAid() {
  const scene = new Scene();
  const model = new Mesh();
  const aid = new Group();
  aid.userData = { ...VIEW_AID };
  aid.add(new Mesh());
  scene.add(model, aid);
  return { scene, model, aid };
}

it('draws the whole model, then puts the cut back', () => {
  const { scene, aid } = sceneWithAid();
  const renderer = { localClippingEnabled: true } as WebGLRenderer;
  const seen = withWholeModel(renderer, scene, () => [renderer.localClippingEnabled, aid.visible]);
  expect(seen).toEqual([false, false]);
  expect([renderer.localClippingEnabled, aid.visible]).toEqual([true, true]);
});

it('puts the cut back after a picture that failed, and leaves a hidden aid hidden', () => {
  const { scene, aid } = sceneWithAid();
  const hidden = new Group();
  hidden.userData = { ...VIEW_AID };
  hidden.visible = false;
  scene.add(hidden);
  const renderer = { localClippingEnabled: true } as WebGLRenderer;
  expect(() =>
    withWholeModel(renderer, scene, () => {
      throw new Error('lost context');
    })
  ).toThrow('lost context');
  expect([renderer.localClippingEnabled, aid.visible, hidden.visible]).toEqual([true, true, false]);
});

it('brings back the parts beside the model that the cut hides, for the picture only', () => {
  const { scene } = sceneWithAid();
  const beside = new Group();
  beside.userData = { ...IN_PICTURES };
  beside.visible = false;
  scene.add(beside);
  const renderer = { localClippingEnabled: true } as WebGLRenderer;
  expect(withWholeModel(renderer, scene, () => beside.visible)).toBe(true);
  expect(beside.visible).toBe(false);
});

it('puts a part that the view moved back in its place, for the picture only', () => {
  const { scene, model } = sceneWithAid();
  model.position.set(1, 2, 3);
  model.userData = inPicturesAt([1, 2, 23]);
  const renderer = { localClippingEnabled: false } as WebGLRenderer;
  const heightInScene = (): number => model.matrixWorld.elements[14];
  const draw = (): number => {
    scene.updateMatrixWorld(true);
    return heightInScene();
  };
  expect(withWholeModel(renderer, scene, draw)).toBe(23);
  expect(model.position.toArray()).toEqual([1, 2, 3]);
  expect(heightInScene()).toBe(3);
});

it('fills in a wireframe for the picture only', () => {
  const { scene, model } = sceneWithAid();
  const wire = new MeshBasicMaterial({ wireframe: true });
  const zones = [new MeshBasicMaterial({ wireframe: true }), new MeshBasicMaterial()];
  model.material = wire;
  scene.add(new Mesh(undefined, zones));
  const renderer = { localClippingEnabled: false } as WebGLRenderer;
  const drawn = (): boolean[] => [wire, ...zones].map((m) => m.wireframe);
  expect(withWholeModel(renderer, scene, drawn)).toEqual([false, false, false]);
  expect(drawn()).toEqual([true, true, false]);
});

it('visits the model without anything under an aid', () => {
  const { scene, model } = sceneWithAid();
  const seen: Object3D[] = [];
  traverseModel(scene, (object) => seen.push(object));
  expect(seen).toEqual([scene, model]);
});
