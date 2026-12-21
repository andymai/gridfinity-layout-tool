import { AlertTriangleIcon, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { SavedDesign } from '@/features/bin-designer/types';
import { BinDesignThumbnail } from '@/features/bin-designer/components/BinDesignThumbnail';
import { designFootprint } from '@/features/bin-designer/utils/designKind';

export interface BatchDesignRow {
  readonly design: SavedDesign;
  /** More than one when the design is cut for the print bed. */
  readonly pieces: number;
  /** Why the design is not in the download. */
  readonly problem?: string;
}

function Thumbnail({ design }: { readonly design: SavedDesign }) {
  return (
    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-elevated">
      {design.thumbnail ? (
        <img
          src={design.thumbnail}
          alt=""
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        design.params && <BinDesignThumbnail params={design.params} size={24} />
      )}
    </span>
  );
}

/** The designs of the export, each with its size, its pieces or the reason that it stays out. */
export function BatchDesignList({ rows }: { readonly rows: readonly BatchDesignRow[] }) {
  const t = useTranslation();
  return (
    <ul className="flex flex-col gap-px">
      {rows.map(({ design, pieces, problem }) => {
        const { width, depth, height } = designFootprint(design);
        const size = height > 0 ? `${width}×${depth}×${height}u` : `${width}×${depth}`;
        return (
          <li key={design.id} className="flex min-h-11 items-center gap-2.5 py-1">
            <Thumbnail design={design} />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'truncate text-sm font-medium',
                  problem === undefined ? 'text-content' : 'text-content-tertiary'
                )}
              >
                {design.name}
              </p>
              {problem !== undefined && (
                <p className="flex items-center gap-1.5 text-xs text-content-secondary">
                  <AlertTriangleIcon size="xs" className="flex-shrink-0 text-warning" />
                  {problem}
                </p>
              )}
            </div>
            <p className="flex-shrink-0 text-right text-xs tabular-nums text-content-tertiary">
              {pieces > 1 && `${t('binDesigner.batchExport.pieces', { count: pieces })} · `}
              {size}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
