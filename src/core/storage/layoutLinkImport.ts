import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignId, Layout } from '@/core/types';
import { hasOversizedMeshAsset } from '@/shared/generation/meshAsset';
import { decodeLayoutLink } from '@/shared/plan/layoutLink';
import { importLayoutJSON, restoreSharedDesigns } from './ShareService';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

type LinkedDesign = Parameters<typeof restoreSharedDesigns>[2][number];

// No server checks the designs of a link, as one does for a cloud share: a
// model over the size limit and an assembly, whose structure the restore
// reads as checked, stay out.
function linkedDesignsOf(json: string): LinkedDesign[] {
  const file = JSON.parse(json) as { linkedDesigns?: unknown };
  if (!Array.isArray(file.linkedDesigns)) return [];
  return file.linkedDesigns.filter(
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
    const bytes = new TextEncoder().encode(`${value}\n${id}`);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest.subarray(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
    ids.set(id, toDesignId(`design_link_${hex}`));
  }
  return ids;
}

/**
 * Loaded on demand: layout links are rare, and startup stays small. The
 * designs of the file get ids derived from the link, so a link that opens
 * again does not add them again.
 */
export async function importLayoutLink(
  value: string
): Promise<{ layout: Layout | null; errors: string[] }> {
  const decoded = await decodeLayoutLink(value);
  if (isOk(decoded)) {
    const imported = importLayoutJSON(decoded.value);
    if (imported.layout === null) return imported;
    try {
      const designs = linkedDesignsOf(decoded.value);
      const ids = await linkDesignIds(value, designs);
      const restored = await restoreSharedDesigns(
        'link',
        imported.layout,
        designs.filter((design) => ids.has(design.id)),
        (id) => ids.get(id) ?? toDesignId(id)
      );
      return { layout: restored.layout, errors: imported.errors };
    } catch {
      return imported;
    }
  }
  const { kind } = decoded.error;
  if (kind === 'newer-version') return { layout: null, errors: [PLAN_LINK_NEEDS_UPDATE] };
  return {
    layout: null,
    errors: [
      kind === 'unsupported'
        ? 'This browser cannot open layout links. Update the browser and try again.'
        : 'The layout link is damaged.',
    ],
  };
}
