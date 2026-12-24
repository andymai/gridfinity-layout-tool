import { useState } from 'react';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { setLabelListPreviewLine } from '@/features/bin-designer/store/labelListPreview';
import { LabelListTable } from '@/features/bin-designer/components/panel/LabelTabsSection/LabelListTable';

export function LabelListFold() {
  const t = useTranslation();
  const lineCount = useDesignerStore((s) => s.params.labelList?.length ?? 0);
  const [open, setOpen] = useState(false);

  return (
    <MoreDisclosure
      label={t('binDesigner.labelList')}
      summary={lineCount > 0 ? t('binDesigner.labelList.lines', { count: lineCount }) : undefined}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setLabelListPreviewLine(null);
      }}
    >
      {open ? <LabelListTable /> : null}
    </MoreDisclosure>
  );
}
