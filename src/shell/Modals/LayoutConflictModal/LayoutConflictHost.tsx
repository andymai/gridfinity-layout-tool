import { useCallback, useState } from 'react';
import { useLayoutConflictStore, useLayoutStore, useToastStore } from '@/core/store';
import { isErr } from '@/core/result';
import { resolveLayoutConflict } from '@/shared/hooks/openLayoutCatchUp';
import { useTranslation } from '@/i18n';
import { LayoutConflictModal, type LayoutConflictChoice } from './LayoutConflictModal';

export function LayoutConflictHost() {
  const t = useTranslation();
  const conflictId = useLayoutConflictStore((s) => s.layoutId);
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const addToast = useToastStore((s) => s.addToast);
  const [pending, setPending] = useState<LayoutConflictChoice | null>(null);

  const choose = useCallback(
    (choice: LayoutConflictChoice) => {
      setPending(choice);
      void resolveLayoutConflict(choice, t('layoutConflict.snapshotLabel'))
        .then(isErr, () => true)
        .then((failed) => {
          setPending(null);
          if (failed) addToast(t('layoutConflict.failed'), 'error');
        });
    },
    [addToast, t]
  );

  return (
    <LayoutConflictModal
      isOpen={conflictId !== null && conflictId === activeLayoutId}
      pending={pending}
      onChoose={choose}
    />
  );
}
