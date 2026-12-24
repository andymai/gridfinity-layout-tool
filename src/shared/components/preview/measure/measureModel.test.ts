import { BoxGeometry, EdgesGeometry, Group, Mesh, MeshBasicMaterial, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { linkCreaseEdges } from '@/shared/components/preview/creaseEdges';
import { FADING_OUT } from '@/shared/components/preview/cutView/viewAids';
import { pickedSurface, pickModel, pickThickness, snapPick } from './measureModel';

/** A block of the given size around its own origin. */
function block(w: number, d: number, h: number, at: readonly [number, number, number]): Mesh {
  const geometry = new BoxGeometry(w, d, h);
  linkCreaseEdges(geometry, new EdgesGeometry(geometry));
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.position.set(...at);
  return mesh;
}

const down = (x: number, y: number): Ray => new Ray(new Vector3(x, y, 100), new Vector3(0, 0, -1));

/** Keeps what is behind y = at, as a cut from the front does. */
const frontCut = (at: number) => ({ normal: { x: 0, y: 1, z: 0 }, constant: -at });
const topCut = (at: number) => ({ normal: { x: 0, y: 0, z: -1 }, constant: at });

describe('measureModel', () => {
  it('picks the part in front, where it is drawn', () => {
    const bin = block(20, 20, 10, [0, 0, 5]);
    const lid = block(20, 20, 2, [0, 0, 40]);
    const model = new Group().add(bin, lid);

    const pick = pickModel(model, down(3, 3), null);

    expect(pick?.part).toBe(lid);
    expect(pick && pickedSurface(pick).z).toBeCloseTo(41);
    const span = pick && pickThickness(pick);
    expect(span?.from.z).toBeCloseTo(41);
    expect(span?.to.z).toBeCloseTo(39);
  });

  it('leaves out the old model while it fades out', () => {
    const old = block(20, 20, 10, [0, 0, 5]);
    old.userData = FADING_OUT;
    const smaller = block(10, 10, 4, [0, 0, 2]);
    const model = new Group().add(old, smaller);
    expect(pickModel(model, down(3, 3), null)?.part).toBe(smaller);
    expect(pickModel(model, down(8, 8), null)).toBeNull();
  });

  it('snaps to the corner of a part that is moved and turned', () => {
    const piece = block(20, 10, 4, [50, 0, 2]);
    piece.rotation.z = Math.PI / 2;
    const pick = pickModel(new Group().add(piece), down(54.6, 9.6), null);
    const corner = pick && snapPick(pick, 1);
    expect(corner?.kind).toBe('vertex');
    expect(corner?.x).toBeCloseTo(55);
    expect(corner?.y).toBeCloseTo(10);
    expect(corner?.z).toBeCloseTo(4);
  });

  it('never snaps to an edge that the cut took away', () => {
    const pick = pickModel(
      new Group().add(block(20, 20, 10, [0, 0, 5])),
      down(0, -9.4),
      frontCut(-9.5)
    );
    const point = pick && snapPick(pick, 1);
    expect(point?.kind).toBe('edge');
    expect(point?.y).toBeCloseTo(-9.5);
  });

  it('snaps to what is left of an edge that the cut crosses', () => {
    const pick = pickModel(
      new Group().add(block(20, 20, 10, [0, 0, 5])),
      down(9.7, 0.3),
      frontCut(0)
    );
    const point = pick && snapPick(pick, 1);
    expect(point?.kind).toBe('vertex');
    expect(point?.x).toBeCloseTo(10);
    expect(point?.y).toBeCloseTo(0);
  });

  it('cuts each part where the screen does, not where its own origin is', () => {
    const lifted = block(20, 20, 10, [0, 0, 5.1]);
    const pick = pickModel(new Group().add(lifted), down(0, 0), topCut(0.05));
    expect(pick).toBeNull();
    const higher = pickModel(new Group().add(lifted), down(0, 0), topCut(0.15));
    expect(higher?.hit.onCut).toBe(true);
    expect(higher && pickedSurface(higher).z).toBeCloseTo(0.15);
  });

  it('measures across the cut of a part that is pulled apart', () => {
    const piece = block(6, 20, 10, [80, 0, 5]);
    const pick = pickModel(new Group().add(piece), down(81, 0), topCut(5));
    const span = pick && pickThickness(pick);
    expect(span?.from.x).toBeCloseTo(83);
    expect(span?.to.x).toBeCloseTo(77);
  });
});
