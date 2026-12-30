import { isErr, isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { hasOversizedMeshAsset } from '@/shared/generation/meshAsset';
import { sha256Hex } from '@/shared/generation/sha256';
import { decodeLayoutLink } from '@/shared/plan/layoutLink';
import { namesLeftOut } from '@/shared/utils/designsLeftOut';
import { canStoreDesigns } from './designStorePort';
import { importLayoutJSON, restoreSharedDesigns } from './ShareService';
import type { LayoutImport } from './ShareService';

type LinkedDesign = Parameters<typeof restoreSharedDesigns>[2][number];

// No server checks the designs of a link, as one does for a cloud share: a
// model over the size limit and an assembly, whose structure the restore
// reads as checked, stay out.
function restorable(designs: readonly unknown[]): LinkedDesign[] {
  return designs.filter(
    (design: unknown): design is LinkedDesign =>
      typeof design === 'object' &&
      design !== null &&
      typeof (design as LinkedDesign).id === 'string' &&
      typeof (design as LinkedDesign).name === 'string' &&
      (design as LinkedDesign).kind !== 'assembly' &&
      !hasOversizedMeshAsset((design as LinkedDesign).params)
  );
}

// A link names its own ids, so a short hash would let a made link take the id
// of a design that came with a cloud share, and replace it.
async function linkDesignIds(
  value: string,
  designs: LinkedDesign[]
): Promise<Map<string, DesignId>> {
  const ids = new Map<string, DesignId>();
  for (const { id } of designs) {
    const hex = await sha256Hex(new TextEncoder().encode(`${value}\n${id}`));
    ids.set(id, toDesignId(`design_link_${hex.slice(0, 40)}`));
  }
  return ids;
}

/**
 * Loaded on demand: layout links are rare, and startup stays small. The
 * designs of the file get ids derived from the link, so a link that opens
 * again does not add them again.
 */
export async function importLayoutLink(
  value: string,
  isWanted: () => boolean = () => true
): Promise<LayoutImport> {
  const decoded = await decodeLayoutLink(value);
  if (isOk(decoded)) {
    const imported = importLayoutJSON(decoded.value);
    if (imported.layout === null) return imported;
    const { linkedDesigns } = JSON.parse(decoded.value) as { linkedDesigns?: unknown };
    const inFile: readonly unknown[] = Array.isArray(linkedDesigns) ? linkedDesigns : [];
    const designs = restorable(inFile);
    if (isErr(await canStoreDesigns(designs))) {
      return { layout: null, errors: [], problem: 'not-loaded' };
    }
    try {
      const ids = await linkDesignIds(value, designs);
      const restored = await restoreSharedDesigns(
        'link',
        imported.layout,
        designs.filter((design) => ids.has(design.id)),
        (id) => ids.get(id) ?? toDesignId(id),
        isWanted
      );
      if (!isWanted()) return { layout: null, errors: [] };
      const leftOut = namesLeftOut(inFile, new Set(Object.keys(restored.designIds)));
      return { layout: restored.layout, errors: imported.errors, leftOut };
    } catch {
      return { ...imported, leftOut: namesLeftOut(inFile, new Set()) };
    }
  }
  return { layout: null, errors: [], problem: decoded.error.kind };
}
