import { describe, expect, it } from 'vitest';
import type { Intersection, Material, Object3D } from 'three';
import {
  BoxGeometry,
  EdgesGeometry,
  Group,
  InstancedBufferGeometry,
  LineSegments,
  LOD,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Vector3,
} from 'three';
import type { CutPlaneEquation } from './cutPlacement';
import { HOVERED_BIT, SELECTED_BIT } from './stencilBits';
import { MODEL_PART } from './viewAids';
import { CutRig, hitsOnKeptHalf, isClosedMesh, mmPerPixel } from './cutRig';

const KEEP_LEFT: CutPlaneEquation = { normal: { x: -1, y: 0, z: 0 }, constant: 2 };

const box = (): Mesh => new Mesh(new BoxGeometry(20, 10, 8), new MeshBasicMaterial());

function cutOf(...parts: Object3D[]) {
  const model = new Group();
  model.add(...parts);
  const rig = new CutRig();
  rig.setPlane(KEEP_LEFT);
  const reported = rig.sync(model);
  const [copies, face, outline, frame] = rig.group.children;
  return { rig, model, reported, copies, face, outline: outline as LineSegments, frame };
}

const planesOf = (object: Object3D): number =>
  ((object as Mesh).material as Material).clippingPlanes?.length ?? 0;

describe('CutRig', () => {
  it('clips the model’s own faces and edge lines, but not its labels', () => {
    const solid = box();
    const edges = new LineSegments(new EdgesGeometry(solid.geometry));
    const label = new Mesh(new InstancedBufferGeometry(), new MeshBasicMaterial());
    cutOf(solid, edges, label);
    expect([solid, edges, label].map(planesOf)).toEqual([1, 1, 0]);
  });

  it('leaves the marks of the tints alone', () => {
    const { copies, face } = cutOf(box());
    const writers = [...copies.children, face]
      .map((object) => (object as Mesh).material as Material)
      .filter(({ stencilWrite }) => stencilWrite);
    expect(writers).toHaveLength(3);
    const marks = SELECTED_BIT | HOVERED_BIT;
    for (const { stencilWriteMask, stencilFuncMask } of writers) {
      expect([stencilWriteMask & marks, stencilFuncMask & marks]).toEqual([0, 0]);
    }
  });

  it('does not draw the same cut again when its plane is resolved again', () => {
    const { rig, model, outline } = cutOf(box());
    const drawn = outline.geometry;
    rig.setPlane({ ...KEEP_LEFT, normal: { ...KEEP_LEFT.normal } });
    rig.sync(model);
    expect(outline.geometry).toBe(drawn);
    rig.setPlane({ ...KEEP_LEFT, constant: 3 });
    rig.sync(model);
    expect(outline.geometry).not.toBe(drawn);
  });

  it('clips every material of a multi-color mesh', () => {
    const materials = [new MeshBasicMaterial(), new MeshBasicMaterial()];
    cutOf(new Mesh(new BoxGeometry(20, 10, 8), materials));
    expect(materials.map((m) => m.clippingPlanes?.length)).toEqual([1, 1]);
  });

  it('clips a part of the model that draws among the chrome', () => {
    const [plate, ring] = [box(), box()];
    plate.renderOrder = 2;
    plate.userData = MODEL_PART;
    ring.renderOrder = 2;
    cutOf(plate, ring);
    expect([plate, ring].map(planesOf)).toEqual([1, 0]);
  });

  it('fills a closed mesh, and only ghosts an open one', () => {
    expect(cutOf(box()).copies.children).toHaveLength(3);
    const sheet = new Mesh(new PlaneGeometry(20, 10), new MeshBasicMaterial());
    expect(cutOf(sheet).copies.children).toHaveLength(1);
  });

  it('outlines the cut where the part stands, not where its mesh was built', () => {
    const part = box();
    part.position.set(0, 0, 30);
    const { outline } = cutOf(part);
    outline.geometry.computeBoundingBox();
    const { min, max } = outline.geometry.boundingBox ?? { min: null, max: null };
    expect(min?.toArray()).toEqual([2, -5, 26]);
    expect(max?.toArray()).toEqual([2, 5, 34]);
  });

  it('reports the box of all parts once, and again when one moves', () => {
    const lid = box();
    lid.position.z = 30;
    const { rig, model, reported } = cutOf(box(), lid);
    expect(reported).toEqual({ min: [-10, -5, -4], max: [10, 5, 34] });
    expect(rig.sync(model)).toBeNull();
    lid.position.z = 50;
    expect(rig.sync(model)?.max).toEqual([10, 5, 54]);
  });

  it('leaves the materials of the model as they were', () => {
    const rig = new CutRig();
    const model = new Group();
    const material = new MeshBasicMaterial();
    model.add(new Mesh(new BoxGeometry(), material));
    rig.sync(model);
    expect(material.clippingPlanes).toHaveLength(1);
    rig.dispose();
    expect(material.clippingPlanes).toBeNull();
  });

  it('draws again after it was disposed', () => {
    const { rig, model, copies } = cutOf(box());
    rig.dispose();
    expect(copies.children).toHaveLength(0);
    expect(rig.sync(model)).not.toBeNull();
    expect(copies.children).toHaveLength(3);
  });

  it('counts a model with detail levels once, and clips every level', () => {
    const fine = box();
    const coarse = box();
    const lod = new LOD();
    lod.addLevel(fine, 0);
    lod.addLevel(coarse, 300);
    fine.visible = false;
    const { copies } = cutOf(lod);
    expect(copies.children).toHaveLength(3);
    expect([fine, coarse].map(planesOf)).toEqual([1, 1]);
  });

  it('leaves out a part that is hidden', () => {
    const hidden = box();
    hidden.visible = false;
    expect(cutOf(box(), hidden).copies.children).toHaveLength(3);
  });

  it('keeps its own drawing out of the way of clicks', () => {
    const { rig } = cutOf(box());
    const hits: Intersection[] = [];
    rig.group.traverse((o) => {
      if (o !== rig.group && 'geometry' in o) (o as Mesh).raycast({} as never, hits);
    });
    expect(hits).toEqual([]);
  });
});

describe('isClosedMesh', () => {
  it('tells a solid from a shell with a face missing', () => {
    const whole = new BoxGeometry(20, 10, 8);
    const open = new BoxGeometry(20, 10, 8);
    open.setIndex(Array.from(open.index?.array ?? []).slice(6));
    expect(isClosedMesh(whole)).toBe(true);
    expect(isClosedMesh(open)).toBe(false);
  });

  it.each([0, 1, 2])('is not taken in by a tube that is open at both ends of axis %i', (axis) => {
    const tube = new BoxGeometry(20, 10, 8).translate(40, -30, 12);
    const pairOfFaces = 12;
    const index = Array.from(tube.index?.array ?? []);
    index.splice(axis * pairOfFaces, pairOfFaces);
    tube.setIndex(index);
    expect(isClosedMesh(tube)).toBe(false);
  });
});

describe('hitsOnKeptHalf', () => {
  it('drops hits on the half that is gone, but keeps the handle', () => {
    const handle = new Mesh();
    const aid = new Group();
    aid.userData = { viewAid: true };
    aid.add(handle);
    const hit = (x: number, object: Object3D): Intersection => ({
      distance: 1,
      point: new Vector3(x, 0, 0),
      object,
    });
    const hits = [hit(5, box()), hit(-5, box()), hit(5, handle)];
    expect(hitsOnKeptHalf(hits, KEEP_LEFT, new Group())).toEqual([hits[1], hits[2]]);
  });

  it('keeps hits on what lies over a cut from the top, such as the compartments', () => {
    const cutFromTop: CutPlaneEquation = { normal: { x: 0, y: 0, z: -1 }, constant: 2 };
    const [model, solid, over] = [new Group(), box(), box()];
    model.add(solid);
    const above = (object: Object3D): Intersection => ({
      distance: 1,
      point: new Vector3(0, 0, 9),
      object,
    });
    const hits = [above(solid), above(over)];
    expect(hitsOnKeptHalf(hits, cutFromTop, model)).toEqual([hits[1]]);
  });
});

describe('mmPerPixel', () => {
  it('matches both projections where they frame the same height', () => {
    const near = new PerspectiveCamera(90, 1, 0.1, 1000);
    near.position.z = 100;
    const flat = new OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
    flat.position.z = 100;
    for (const camera of [near, flat]) camera.updateMatrixWorld();
    expect(mmPerPixel(near, new Vector3(), 400)).toBeCloseTo(0.5);
    expect(mmPerPixel(flat, new Vector3(), 400)).toBeCloseTo(0.5);
  });
});
