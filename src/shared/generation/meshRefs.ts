/**
 * Moving mesh assets between their inline form and refs into the local mesh
 * store (`meshStore.ts`).
 *
 * Stored designs and versions hold refs, so a mesh is kept once however many
 * records name it. Everything that leaves the device (sync, shares, publish,
 * file exports) is built inline from them, byte for byte what the inline
 * design produced.
 */

import { err, isErr, ok, storageMeshMissing } from '@/core/result';
import type { Result, StorageMeshMissingError } from '@/core/result';
import type { BinParams } from '@/shared/types/bin';
import { bytesToBase64, isMeshAssetRef } from './meshAsset';
import type { MeshAsset, MeshAssetEntry, MeshAssetRef } from './meshAsset';
import { encodeMeshFile, parseMeshFile } from './meshFile';
import { hasMeshOutlines, setMeshOutlines } from './meshOutlines';
import { getMeshFile, putMeshFile } from './meshStore';
import { sha256Hex } from './sha256';

/** A design, version body or payload: bin params, or an item structure. */
export interface MeshHolder {
  readonly params?: unknown;
  readonly structure?: unknown;
}

type MeshAssetMap = Readonly<Record<string, MeshAssetEntry>>;

function isEntry(value: unknown): value is MeshAssetEntry {
  return typeof value === 'object' && value !== null;
}

function meshAssetsOf(params: unknown): MeshAssetMap | undefined {
  if (typeof params !== 'object' || params === null) return undefined;
  const assets = (params as { meshAssets?: unknown }).meshAssets;
  return typeof assets === 'object' && assets !== null ? (assets as MeshAssetMap) : undefined;
}

function importedMeshAssetOf(structure: unknown): MeshAssetEntry | undefined {
  if (typeof structure !== 'object' || structure === null) return undefined;
  const { kind, asset } = structure as { kind?: unknown; asset?: unknown };
  return kind === 'importedMesh' && isEntry(asset) ? asset : undefined;
}

export interface MeshAssetFile {
  readonly ref: MeshAssetRef;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

const assetFiles = new WeakMap<MeshAsset, Promise<MeshAssetFile | null>>();

async function encodeAssetFile(asset: MeshAsset): Promise<MeshAssetFile | null> {
  const file = encodeMeshFile(asset);
  if (isErr(file)) return null;
  const ref: MeshAssetRef = {
    name: asset.name,
    hash: await sha256Hex(file.value),
    triangleCount: asset.triangleCount,
    sizeMm: asset.sizeMm,
    bytes: file.value.byteLength,
  };
  return { ref, bytes: file.value };
}

/**
 * An inline asset's mesh file and the ref that names it, without storing
 * either; null when the file format cannot hold the asset.
 */
export function meshAssetFile(asset: MeshAsset): Promise<MeshAssetFile | null> {
  let known = assetFiles.get(asset);
  if (!known) {
    known = encodeAssetFile(asset).catch(() => null);
    assetFiles.set(asset, known);
  }
  return known;
}

const storing = new WeakMap<MeshAsset, Promise<MeshAssetRef | null>>();

async function writeMeshAsset(asset: MeshAsset): Promise<MeshAssetRef | null> {
  const file = await meshAssetFile(asset);
  if (!file || (await putMeshFile(file.bytes)) === null) return null;
  setMeshOutlines(file.ref.hash, asset.outlines);
  return file.ref;
}

/**
 * Store an inline asset's file and answer its ref, or null when the file could
 * not be written, in which case the caller keeps the asset inline.
 */
export function storeMeshAsset(asset: MeshAsset): Promise<MeshAssetRef | null> {
  const known = storing.get(asset);
  if (known) return known;
  const pending = writeMeshAsset(asset).catch(() => null);
  storing.set(asset, pending);
  void pending.then((ref) => {
    if (ref === null) storing.delete(asset);
  });
  return pending;
}

/** The inline form of an entry, or null when a ref's file is not on this device. */
export async function resolveMeshAsset(entry: MeshAssetEntry): Promise<MeshAsset | null> {
  if (!isMeshAssetRef(entry)) return entry;
  const bytes = await getMeshFile(entry.hash);
  if (!bytes) return null;
  const parsed = parseMeshFile(bytes);
  if (isErr(parsed)) return null;
  setMeshOutlines(entry.hash, parsed.value.outlines);
  return {
    name: entry.name,
    data: bytesToBase64(parsed.value.geometry),
    triangleCount: entry.triangleCount,
    sizeMm: entry.sizeMm,
    outlines: parsed.value.outlines,
  };
}

async function mapAssets(
  assets: MeshAssetMap,
  convert: (entry: MeshAssetEntry) => Promise<MeshAssetEntry>
): Promise<Record<string, MeshAssetEntry> | null> {
  let changed = false;
  const next: Record<string, MeshAssetEntry> = {};
  for (const [id, entry] of Object.entries(assets)) {
    next[id] = isEntry(entry) ? await convert(entry) : entry;
    if (next[id] !== entry) changed = true;
  }
  return changed ? next : null;
}

async function mapHolder<T extends MeshHolder>(
  holder: T,
  convert: (entry: MeshAssetEntry) => Promise<MeshAssetEntry>
): Promise<T> {
  let result = holder;
  const assets = meshAssetsOf(holder.params);
  const nextAssets = assets ? await mapAssets(assets, convert) : null;
  if (nextAssets) {
    result = { ...result, params: { ...(holder.params as BinParams), meshAssets: nextAssets } };
  }
  const asset = importedMeshAssetOf(holder.structure);
  const nextAsset = asset ? await convert(asset) : asset;
  if (nextAsset !== asset) {
    result = { ...result, structure: { ...(holder.structure as object), asset: nextAsset } };
  }
  return result;
}

/**
 * Store every inline asset in `holder` and swap in its ref. Idempotent, and an
 * asset whose file cannot be written stays inline, so nothing is lost. Answers
 * `holder` itself when nothing changed.
 */
export function storeHolderMeshes<T extends MeshHolder>(holder: T): Promise<T> {
  return mapHolder(holder, async (entry) =>
    isMeshAssetRef(entry) ? entry : ((await storeMeshAsset(entry)) ?? entry)
  );
}

function holderRefs(holder: MeshHolder): MeshAssetRef[] {
  const entries = [
    ...Object.values(meshAssetsOf(holder.params) ?? {}),
    importedMeshAssetOf(holder.structure),
  ];
  return entries.filter((e): e is MeshAssetRef => isEntry(e) && isMeshAssetRef(e));
}

/**
 * Swap every ref in `holder` (or only those naming a hash in `only`) for its
 * inline asset. Fails when such a ref's file is not on this device: a payload
 * missing a mesh must not go out in place of the one that has it.
 */
export async function inlineHolderMeshes<T extends MeshHolder>(
  holder: T,
  only?: ReadonlySet<string>
): Promise<Result<T, StorageMeshMissingError>> {
  const inline = new Map<MeshAssetEntry, MeshAsset>();
  for (const ref of holderRefs(holder)) {
    if (only && !only.has(ref.hash)) continue;
    const asset = await resolveMeshAsset(ref);
    if (!asset) return err(storageMeshMissing(ref.hash));
    inline.set(ref, asset);
  }
  return ok(await mapHolder(holder, (entry) => Promise.resolve(inline.get(entry) ?? entry)));
}

/** {@link inlineHolderMeshes} for bare bin params. */
export async function inlineParamsMeshes(
  params: BinParams
): Promise<Result<BinParams, StorageMeshMissingError>> {
  const inline = await inlineHolderMeshes({ params });
  return isErr(inline) ? inline : ok(inline.value.params);
}

/** The hash of every ref `holder` holds. */
export function holderMeshHashes(holder: MeshHolder): string[] {
  return holderRefs(holder).map((ref) => ref.hash);
}

// The read of each hash in flight, which a later caller waits on rather than starting its own.
const loadingOutlines = new Map<string, Promise<void>>();
// Asked for while a read of them ran, which may have found the file missing
// just before it arrived: that read goes again.
const outlinesAskedAgain = new Set<string>();

async function readOutlines(hash: string): Promise<void> {
  try {
    do {
      outlinesAskedAgain.delete(hash);
      const bytes = await getMeshFile(hash);
      const parsed = bytes ? parseMeshFile(bytes) : null;
      if (parsed && !isErr(parsed)) setMeshOutlines(hash, parsed.value.outlines);
    } while (outlinesAskedAgain.has(hash) && !hasMeshOutlines(hash));
  } finally {
    loadingOutlines.delete(hash);
    outlinesAskedAgain.delete(hash);
  }
}

/**
 * Read the outlines of every ref not yet on this thread, and wait for the reads
 * already in flight; a file this device lacks stays pending.
 */
export async function loadMeshOutlines(entries: Iterable<MeshAssetEntry>): Promise<void> {
  const reads = new Map<string, Promise<void>>();
  for (const e of entries) {
    if (!isEntry(e) || !isMeshAssetRef(e) || hasMeshOutlines(e.hash) || reads.has(e.hash)) {
      continue;
    }
    const running = loadingOutlines.get(e.hash);
    if (running) {
      outlinesAskedAgain.add(e.hash);
      reads.set(e.hash, running);
      continue;
    }
    const read = readOutlines(e.hash);
    loadingOutlines.set(e.hash, read);
    reads.set(e.hash, read);
  }
  await Promise.all(reads.values());
}
