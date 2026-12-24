import { Spherical, Vector3 } from 'three';

/**
 * The angles of an eye around its target, for a scene whose up is z. Three's own
 * have their pole on y, so a turn between two of those from the front to the back
 * goes over the top and flips the picture. `theta` is 0 at the front.
 */
export function turntableAngles(x: number, y: number, z: number): Spherical {
  return new Spherical().setFromCartesianCoords(x, z, -y);
}

export function turntableOffset(angles: Spherical): Vector3 {
  const { x, y, z } = new Vector3().setFromSpherical(angles);
  return new Vector3(x, -z, y);
}

/** The same turn, by the short way around. */
export function shortWay(theta: number): number {
  return Math.atan2(Math.sin(theta), Math.cos(theta));
}
