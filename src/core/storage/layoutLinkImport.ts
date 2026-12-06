import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { hasOversizedMeshAsset } from '@/shared/generation/meshAsset';
import { decodeLayoutLink } from '@/shared/plan/layoutLink';
import { importLayoutJSON, restoreSharedDesigns } from './ShareService';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

type LinkedDesign = Parameters<typeof restoreSharedDesigns>[2][number];

// No server bounds the models of a link, as one does for a cloud share.
function linkedDesignsOf(json: string): LinkedDesign[] {
  const file = JSON.parse(json) as { linkedDesigns?: unknown };
  if (!Array.isArray(file.linkedDesigns)) return [];
  return file.linkedDesigns.filter(
    (design: unknown): design is LinkedDesign =>
      typeof design === 'object' &&
      design !== null &&
      typeof (design as LinkedDesign).id === 'string' &&
      typeof (design as LinkedDesign).name === 'string' &&
      !hasOversizedMeshAsset((design as LinkedDesign).params)
  );
}

/**
 * Loaded on demand: layout links are rare, and startup stays small. The
 * designs of the file get ids derived from the link, as those of a cloud share
 * do, so a link that opens again does not add them again.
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
      const restored = await restoreSharedDesigns(`link:${value}`, imported.layout, designs);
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
