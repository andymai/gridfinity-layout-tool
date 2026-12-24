/**
 * Thumbnail capture utility for the Bin Designer.
 *
 * Captures the current state of the Three.js preview canvas and
 * resizes it to a small data URL for storage in IndexedDB.
 */

import type {
  Camera,
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Object3D,
  Material,
  Color,
} from 'three';
import {
  Vector3,
  Group,
  Mesh,
  LineSegments,
  LineBasicMaterial,
  BufferGeometry,
  BufferAttribute,
  MeshStandardMaterial,
} from 'three';
import {
  ISOMETRIC_DIRECTION,
  FRONT_DIRECTION,
  SIDE_DIRECTION,
  calculateIdealDistance,
} from './cameraFraming';
import type { CameraDirection } from './cameraFraming';
import { bytesToBase64 } from '@/shared/generation/meshAsset';
import {
  isInPictures,
  traverseModel,
  withPicturePlaces,
  withWholeModel,
} from '@/shared/components/preview/cutView/viewAids';
import { withThemePreviewColors } from '@/shared/components/preview/withThemePreviewColors';

/** Thumbnail size for IndexedDB storage (high res for crisp display at any size) */
const THUMBNAIL_SIZE = 384;

/** Module-level ref to the preview canvas element, set by PreviewCanvas */
let previewCanvasEl: HTMLCanvasElement | null = null;

/** Module-level refs for Three.js context, set by PreviewCanvas */
let previewRenderer: WebGLRenderer | null = null;
let previewScene: Scene | null = null;
let previewCamera: PerspectiveCamera | null = null;
// The camera that draws the view on screen. In orthographic mode it is not
// previewCamera, which keeps its last perspective pose.
let previewViewCamera: Camera | null = null;
let previewInvalidate: (() => void) | null = null;
/**
 * Register the provided canvas as the module-level preview canvas used for thumbnail generation.
 *
 * @param canvas - The HTMLCanvasElement to use as the preview source when capturing thumbnails
 */
export function setPreviewCanvas(canvas: HTMLCanvasElement): void {
  previewCanvasEl = canvas;
}

/**
 * Register the Three.js renderer, scene, and camera for preset-angle thumbnail captures.
 * `invalidate` asks the canvas for a frame of its own, which also has the view cube.
 */
export function setPreviewContext(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  invalidate?: () => void
): void {
  previewRenderer = renderer;
  previewScene = scene;
  previewCamera = camera;
  previewInvalidate = invalidate ?? null;
}

/** Register the camera that draws the view on screen, perspective or orthographic. */
export function setPreviewViewCamera(camera: Camera): void {
  previewViewCamera = camera;
}

export function previewViewCanvas(): HTMLCanvasElement | null {
  return previewCanvasEl;
}

/**
 * Clear the stored preview canvas reference.
 *
 * After calling this, no preview canvas is registered and thumbnail capture will treat the preview as unavailable.
 */
export function clearPreviewCanvas(): void {
  previewCanvasEl = null;
  previewRenderer = null;
  previewScene = null;
  previewCamera = null;
  previewViewCamera = null;
  previewInvalidate = null;
}

/** Puts the view back on screen after a picture was drawn on its canvas. */
function repaintView(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
  try {
    renderer.render(scene, camera);
  } catch {
    // A lost context repaints on its next frame.
  }
  previewInvalidate?.();
}

/**
 * Capture a centered square thumbnail of the current 3D preview canvas.
 *
 * Produces a WebP image scaled to THUMBNAIL_SIZE × THUMBNAIL_SIZE by
 * center-cropping the preview canvas. WebP provides better quality than
 * JPEG at similar file sizes.
 *
 * @returns A WebP data URL for the generated thumbnail, or `null` if the
 *   preview canvas or 2D context is unavailable or if an error occurs.
 */
export interface ThumbnailCaptureOptions {
  /** Output edge length in pixels. Defaults to THUMBNAIL_SIZE. */
  readonly size?: number;
  /** Image MIME type. Defaults to 'image/webp'. */
  readonly mimeType?: 'image/webp' | 'image/png';
  /** Encoder quality (ignored for PNG). Defaults to 0.9. */
  readonly quality?: number;
  /** Camera direction for preset captures. Defaults to ISOMETRIC_DIRECTION. */
  readonly direction?: CameraDirection;
}

export interface BinFramingDimensions {
  width: number;
  depth: number;
  height: number;
  gridUnitMm: number;
  /** Y-axis pitch for non-square grids; defaults to gridUnitMm. */
  gridUnitMmY?: number;
  heightUnitMm: number;
}

/**
 * Run `draw` on a frame of the current view with the whole model in theme
 * colors, then repaint the view as it was. The screen itself can show the model
 * cut, on a custom background, and with the view cube over it.
 */
function withThemeFrame<T>(draw: () => T): T {
  const renderer = previewRenderer;
  const scene = previewScene;
  const camera = previewViewCamera ?? previewCamera;
  if (!renderer || !scene || !camera) return draw();
  try {
    return withWholeModel(renderer, scene, () =>
      withThemePreviewColors(() => {
        renderer.render(scene, camera);
        return draw();
      })
    );
  } finally {
    repaintView(renderer, scene, camera);
  }
}

export function captureThumbnail(options?: ThumbnailCaptureOptions): string | null {
  if (!previewCanvasEl) return null;
  try {
    return withThemeFrame(() => drawPreviewCanvas(options));
  } catch {
    return drawPreviewCanvas(options);
  }
}

function drawPreviewCanvas(options?: ThumbnailCaptureOptions): string | null {
  if (!previewCanvasEl) return null;

  const size = options?.size ?? THUMBNAIL_SIZE;
  const mimeType = options?.mimeType ?? 'image/webp';
  const quality = options?.quality ?? 0.9;

  try {
    // Create an offscreen canvas at thumbnail size
    const offscreen = document.createElement('canvas');
    offscreen.width = size;
    offscreen.height = size;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;

    // Draw the preview canvas scaled down to thumbnail size (center-crop to square)
    const src = previewCanvasEl;
    const srcSize = Math.min(src.width, src.height);
    const srcX = (src.width - srcSize) / 2;
    const srcY = (src.height - srcSize) / 2;

    ctx.drawImage(src, srcX, srcY, srcSize, srcSize, 0, 0, size, size);

    return offscreen.toDataURL(mimeType, quality);
  } catch {
    // Canvas may be tainted or unavailable
    return null;
  }
}

function isMesh(obj: Object3D): obj is Mesh {
  return 'isMesh' in obj && obj.isMesh === true;
}

function isLineSegments(obj: Object3D): obj is LineSegments {
  return 'isLineSegments' in obj && obj.isLineSegments === true;
}

/**
 * True for a mesh whose rendered shape lives in per-instance attributes rather
 * than in `position`. Troika's `<Text>` (GlyphsGeometry) and drei's fat
 * `<Line>` (LineSegmentsGeometry) both extend `InstancedBufferGeometry`, and
 * both are `Mesh` subclasses, so the plain `isMesh` sweep collected them.
 * Merging one drops the instancing and the custom shader, leaving its single
 * base quad baked in the model's own color: the stray white squares and
 * slivers that dimension lines and name labels left in published GLBs.
 */
function isInstancedGeometry(geo: BufferGeometry): boolean {
  return 'isInstancedBufferGeometry' in geo && geo.isInstancedBufferGeometry === true;
}

/** Black edge lines, matching BinMesh's `EDGE_COLOR` in the 2D preview. */
const EXPORT_EDGE_COLOR = 0x000000;

/**
 * `BufferGeometry.getAttribute` is typed non-null upstream but returns
 * `undefined` when the attribute is absent. Re-widen so the runtime guard the
 * value actually needs isn't flagged as an unnecessary condition.
 */
function positionVertexCount(geo: BufferGeometry): number {
  const pos = geo.getAttribute('position') as
    | ReturnType<BufferGeometry['getAttribute']>
    | undefined;
  return pos ? pos.count : 0;
}

/**
 * Toggle the preview's black edge overlay, for marketing captures only.
 *
 * The outline pass is what makes the preview read as a CAD viewport, which is
 * right in the designer and wrong in a search-result thumbnail. Returns the
 * number of overlays toggled so a capture script can fail loudly instead of
 * silently shipping an image that still has them.
 */
export function __setEdgeVisibility(visible: boolean): number {
  if (!previewScene) return 0;
  let toggled = 0;
  previewScene.traverse((obj) => {
    if (!isLineSegments(obj)) return;
    obj.visible = visible;
    toggled++;
  });
  // The canvas runs frameloop="demand", so a visibility change alone never
  // reaches the drawing buffer the capture reads.
  if (previewRenderer && previewCamera) {
    previewRenderer.render(previewScene, previewCamera);
  }
  return toggled;
}

export function __debugSceneMaterials(): unknown {
  if (!previewScene) return null;
  const out: unknown[] = [];
  previewScene.traverse((obj) => {
    if (!obj.visible || !isMesh(obj)) return;
    const geo = obj.geometry;
    const mat = obj.material;
    if (Array.isArray(mat)) {
      out.push({
        name: obj.name,
        type: 'array',
        materials: mat.map((m) => {
          const c = (m as { color?: Color }).color;
          return { type: m.type, hex: c ? c.getHexString() : null };
        }),
        groups: geo.groups.map((g) => ({ mi: g.materialIndex, count: g.count })),
        vertexCount: positionVertexCount(geo),
      });
    } else {
      const c = (mat as { color?: Color }).color;
      out.push({
        name: obj.name,
        type: 'single',
        hex: c ? c.getHexString() : null,
        vertexCount: positionVertexCount(geo),
      });
    }
  });
  return out;
}

/** Reads a `.color` Color off a material instance without a non-null assertion. */
function materialColor(material: Material): Color | null {
  const c = (material as { color?: Color }).color;
  return c ?? null;
}

/** Representative finish for the single baked export material (matches BinMesh). */
const EXPORT_ROUGHNESS = 0.45;
const EXPORT_METALNESS = 0;

/**
 * Build a per-vertex linear-RGB color buffer for one mesh's geometry, reading
 * the ACTUAL rendered material color of each face.
 *
 * For an array material, each geometry group names a `materialIndex`; we look up
 * that slot's material `.color` and paint every vertex the group covers. For a
 * single material, every vertex takes that one color. THREE.Color components are
 * already in linear working space, which is exactly what glTF `COLOR_0` expects,
 * so the components are copied straight through with no extra conversion.
 *
 * Returns null for a mesh whose material exposes no color at all (shadow/ground
 * helper planes), so the export can skip it rather than bake stray white.
 */
function bakeVertexColors(
  geo: BufferGeometry,
  material: Material | Material[]
): Float32Array | null {
  const vertexCount = geo.getAttribute('position').count;

  const paint = (
    colors: Float32Array,
    start: number,
    end: number,
    rgb: readonly [number, number, number]
  ): void => {
    for (let v = start; v < end; v++) {
      colors[v * 3] = rgb[0];
      colors[v * 3 + 1] = rgb[1];
      colors[v * 3 + 2] = rgb[2];
    }
  };

  if (Array.isArray(material)) {
    const bodyColor = material.map(materialColor).find((c) => c !== null) ?? null;
    if (!bodyColor) return null;
    const colors = new Float32Array(vertexCount * 3);
    // Body color is the baseline for any vertex no group covers (e.g. ungrouped
    // ranges between feature groups), matching how those faces render gray.
    paint(colors, 0, vertexCount, [bodyColor.r, bodyColor.g, bodyColor.b]);
    for (const grp of geo.groups) {
      const mat = material.at(grp.materialIndex ?? 0);
      const color = mat ? materialColor(mat) : null;
      const rgb: readonly [number, number, number] = color
        ? [color.r, color.g, color.b]
        : [bodyColor.r, bodyColor.g, bodyColor.b];
      paint(colors, grp.start, grp.start + grp.count, rgb);
    }
    return colors;
  }

  const color = materialColor(material);
  if (!color) return null;
  const colors = new Float32Array(vertexCount * 3);
  paint(colors, 0, vertexCount, [color.r, color.g, color.b]);
  return colors;
}

/**
 * Export the registered preview scene as a binary GLB (glTF) ArrayBuffer.
 *
 * Reads each visible mesh's real rendered material color(s) and bakes them into
 * a per-vertex `color` attribute on ONE merged geometry, exported with a single
 * `MeshStandardMaterial({ vertexColors: true })`. Baking the true colors avoids
 * the GLTFExporter default-material substitution that previously dropped some
 * feature colors (e.g. divider teal), and collapsing to one primitive keeps
 * Draco's per-primitive overhead negligible. Lights are excluded (only `Mesh`
 * and `LineSegments` objects are collected), as are the annotation overlays
 * that only look like meshes (see {@link isInstancedGeometry}).
 *
 * @returns A GLB ArrayBuffer, or `null` if no preview scene is registered or
 *   the scene contains no visible meshes.
 */
export async function exportPreviewGlb(): Promise<ArrayBuffer | null> {
  const scene = previewScene;
  if (!scene) return null;

  const geometries: BufferGeometry[] = [];
  const edgeGeometries: BufferGeometry[] = [];
  const bake = (obj: Object3D): void => {
    if (!obj.visible && !isInPictures(obj)) return;
    // Selection chrome (rotation ring, resize handles) marks itself with
    // renderOrder >= 2 — the same convention captureThumbnailAtPreset hides.
    if (obj.renderOrder >= 2) return;

    // Precomputed BREP edge lines — baked so the live 3D preview shows the same
    // black outlines as the 2D thumbnail. Position only; black material below.
    if (isLineSegments(obj)) {
      const edge = obj.geometry.clone();
      edge.applyMatrix4(obj.matrixWorld);
      const stripped = new BufferGeometry();
      stripped.setAttribute('position', edge.getAttribute('position'));
      edgeGeometries.push(stripped);
      return;
    }

    if (!isMesh(obj)) return;
    if (isInstancedGeometry(obj.geometry)) return;
    let geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);
    // Non-indexed so vertices are unshared across faces: a per-vertex color can
    // then represent per-face material colors without bleeding across groups,
    // and merging never trips on mismatched index buffers. Draco re-indexes at
    // compression time.
    if (geo.index) geo = geo.toNonIndexed();

    const colors = bakeVertexColors(geo, obj.material);
    // A color-less mesh (shadow/ground helper) bakes no buffer — skip it rather
    // than merge a layout-mismatched geometry.
    if (!colors) return;

    // Strip every attribute except position + the baked color so all geometries
    // share one layout and mergeGeometries accepts the batch.
    const merged = new BufferGeometry();
    merged.setAttribute('position', geo.getAttribute('position'));
    merged.setAttribute('color', new BufferAttribute(colors, 3));
    geometries.push(merged);
  };
  withPicturePlaces(scene, () => {
    scene.updateMatrixWorld(true);
    traverseModel(scene, bake);
  });

  if (geometries.length === 0) return null;

  const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');

  // mergeGeometries returns null on incompatible input despite its non-null
  // type; the typed helper isolates that runtime-null contract.
  const merge = (parts: BufferGeometry[]): BufferGeometry | null => {
    const result: unknown = mergeGeometries(parts, false);
    return result instanceof BufferGeometry ? result : null;
  };

  const combined = geometries.length === 1 ? geometries[0] : merge(geometries);
  if (!combined) return null;
  combined.clearGroups();

  const group = new Group();
  group.add(
    new Mesh(
      combined,
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: EXPORT_ROUGHNESS,
        metalness: EXPORT_METALNESS,
      })
    )
  );

  const edges =
    edgeGeometries.length === 0
      ? null
      : edgeGeometries.length === 1
        ? edgeGeometries[0]
        : merge(edgeGeometries);
  if (edges) {
    group.add(new LineSegments(edges, new LineBasicMaterial({ color: EXPORT_EDGE_COLOR })));
  }

  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const out = await new GLTFExporter().parseAsync(group, { binary: true, onlyVisible: true });
  return out as ArrayBuffer;
}

/**
 * Capture a thumbnail from the standard isometric angle, regardless of the user's
 * current camera position. Temporarily repositions the camera, renders one frame,
 * captures, then restores.
 *
 * Falls back to `captureThumbnail()` (current view) if Three.js context is unavailable.
 *
 * @param binDimensions - Width, depth, height in grid units for framing
 * @returns WebP data URL or null
 */
export function captureThumbnailAtPreset(
  binDimensions: BinFramingDimensions,
  options?: ThumbnailCaptureOptions
): string | null {
  if (!previewRenderer || !previewScene || !previewCamera) {
    // Context not registered — fall back to current-view capture
    return captureThumbnail(options);
  }

  try {
    const direction = options?.direction ?? ISOMETRIC_DIRECTION;
    return atPreset(binDimensions, direction, (renderer, scene, camera) =>
      withThemePreviewColors(() => {
        renderer.render(scene, camera);
        return drawPreviewCanvas(options);
      })
    );
  } catch {
    return captureThumbnail(options);
  }
}

/**
 * Runs `draw` while the view canvas holds the view on screen with the whole
 * model. Null when no view is registered.
 */
export function drawCurrentView<T>(draw: (canvas: HTMLCanvasElement) => T): T | null {
  const canvas = previewCanvasEl;
  const renderer = previewRenderer;
  const scene = previewScene;
  const camera = previewViewCamera ?? previewCamera;
  if (canvas === null) return null;
  if (!renderer || !scene || !camera) return draw(canvas);
  try {
    return withWholeModel(renderer, scene, () => {
      renderer.render(scene, camera);
      return draw(canvas);
    });
  } finally {
    repaintView(renderer, scene, camera);
  }
}

/**
 * Runs `draw` while the view canvas holds a frame of the live scene from
 * `direction`, framed on the bin, in the reader's own colors. Null when no
 * view is registered.
 */
export function drawViewAtPreset<T>(
  binDimensions: BinFramingDimensions,
  direction: CameraDirection,
  draw: (canvas: HTMLCanvasElement) => T
): T | null {
  const canvas = previewCanvasEl;
  if (canvas === null) return null;
  return atPreset(binDimensions, direction, (renderer, scene, camera) => {
    renderer.render(scene, camera);
    return draw(canvas);
  });
}

/**
 * Runs `render` with the perspective camera framed on the bin from
 * `direction`, and the ghost overlays hidden. The pose and the overlays come
 * back, and the view repaints, in the same task, so the screen never shows
 * the move. Null when no context is registered.
 */
function atPreset<T>(
  binDimensions: BinFramingDimensions,
  direction: CameraDirection,
  render: (renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) => T
): T | null {
  const renderer = previewRenderer;
  const scene = previewScene;
  const camera = previewCamera;
  if (!renderer || !scene || !camera) return null;
  const { width, depth, height, gridUnitMm, gridUnitMmY, heightUnitMm } = binDimensions;
  const binCenter = new Vector3(0, 0, (height * heightUnitMm) / 2);
  // On a canvas narrower than tall, the horizontal field of view is the one that must hold the bin.
  const horizontalFov =
    (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 360) / Math.PI;
  const idealDistance = calculateIdealDistance(
    width,
    depth,
    height,
    Math.min(camera.fov, horizontalFov),
    gridUnitMm,
    heightUnitMm,
    gridUnitMmY ?? gridUnitMm
  );
  const savedPosition = camera.position.clone();
  const savedUp = camera.up.clone();
  const savedQuaternion = camera.quaternion.clone();
  const savedFar = camera.far;
  // Ghost overlays (renderOrder >= 2) are transient wireframes and dividers
  // that show during mesh generation.
  const hidden: Object3D[] = [];
  try {
    camera.position.copy(
      new Vector3(direction.x, direction.y, direction.z)
        .multiplyScalar(idealDistance)
        .add(binCenter)
    );
    camera.up.set(0, 0, 1);
    camera.lookAt(binCenter);
    camera.far = Math.max(savedFar, idealDistance * 2);
    camera.updateProjectionMatrix();
    return withWholeModel(renderer, scene, () => {
      scene.traverse((obj) => {
        if (obj.renderOrder >= 2 && obj.visible) {
          hidden.push(obj);
          obj.visible = false;
        }
      });
      try {
        return render(renderer, scene, camera);
      } finally {
        for (const obj of hidden) obj.visible = true;
      }
    });
  } finally {
    // The exact pose, which keeps the reader's orbit target.
    camera.position.copy(savedPosition);
    camera.up.copy(savedUp);
    camera.quaternion.copy(savedQuaternion);
    camera.far = savedFar;
    camera.updateProjectionMatrix();
    repaintView(renderer, scene, previewViewCamera ?? camera);
  }
}

const COMMUNITY_CAPTURE_DIRECTIONS: readonly CameraDirection[] = [
  ISOMETRIC_DIRECTION,
  FRONT_DIRECTION,
  SIDE_DIRECTION,
];

/**
 * Capture distinct preset-angle thumbnails (isometric, front, side) for a
 * community publish submission, as 384px WebP data URLs.
 *
 * Unlike captureThumbnailAtPreset, a missing preview context returns null
 * instead of silently falling back to identical current-view crops: community
 * uploads need genuinely different angles, so the fallback would only produce
 * duplicates.
 */
export function captureCommunityThumbnails(
  binDimensions: BinFramingDimensions
): Promise<string[] | null> {
  if (!previewRenderer || !previewScene || !previewCamera) return Promise.resolve(null);

  const shots: string[] = [];
  for (const direction of COMMUNITY_CAPTURE_DIRECTIONS) {
    const shot = captureThumbnailAtPreset(binDimensions, { direction });
    if (shot) shots.push(shot);
  }
  return Promise.resolve(shots.length > 0 ? shots : null);
}

/**
 * Export the current preview mesh as a base64-encoded binary GLB for a
 * community publish submission. Server-side validation caps the decoded size
 * (MAX_COMMUNITY_GLB_BYTES) and checks the glTF magic bytes.
 */
export async function exportCommunityGlb(): Promise<string | null> {
  const buf = await exportPreviewGlb();
  if (!buf) return null;
  return bytesToBase64(new Uint8Array(buf));
}
