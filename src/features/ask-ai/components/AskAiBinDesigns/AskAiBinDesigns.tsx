import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { binDesignsData } from '../../utils/binDesignCalls';

interface AskAiBinDesignsProps {
  readonly call: PreparedCall;
}

export function AskAiBinDesigns({ call }: AskAiBinDesignsProps) {
  const t = useTranslation();
  const data = binDesignsData(call);
  if (data === null) return null;
  return (
    <div className="space-y-2 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <p className="text-xs text-content-secondary">{t('layoutExport.createDesignsHint')}</p>
      <ul className="max-h-60 space-y-1 overflow-auto">
        {data.designs.map(({ width, depth, height, bins }, index) => (
          // Two designs can have one size, such as one at the drawer edge, and the list never moves.
          <li key={index} className="flex justify-between gap-3">
            <span className="font-medium text-content">{`${width}×${depth}×${height}`}</span>
            <span className="text-content-tertiary">{t('layouts.binCount', { count: bins })}</span>
          </li>
        ))}
      </ul>
      {data.left > 0 && (
        <p className="text-xs text-content-secondary">
          {t('layoutExport.designsLeft', { count: data.left })}
        </p>
      )}
      <p className="text-xs text-content-secondary">{t('askAi.binDesigns.undoNote')}</p>
    </div>
  );
}
