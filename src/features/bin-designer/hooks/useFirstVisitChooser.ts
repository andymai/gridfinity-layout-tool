import { useCallback, useEffect, useState } from 'react';
import {
  getFirstVisitChooserVariant,
  type FirstVisitChooserVariant,
} from '@/features/bin-designer/hooks/firstVisitChooserFlag';
import { useDesignerFirstRun } from '@/features/bin-designer/hooks/useDesignerFirstRun';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { isDevRuntime } from '@/shared/utils/devRuntime';
import { isNewDesignerLanding } from '@/shared/utils/newDesignerLanding';

export type FirstVisitChooserArm = 'none' | 'pending' | FirstVisitChooserVariant;

export interface UseFirstVisitChooserReturn {
  arm: FirstVisitChooserArm;
  markChooserSeen: () => void;
}

const store = createLocalStorageFlagStore({
  chooserSeen: 'gridfinity-designer-chooser-seen',
});

export const syncFirstVisitChooserFlags = store.sync;

export function useFirstVisitChooser(): UseFirstVisitChooserReturn {
  const [newLanding] = useState(isNewDesignerLanding);
  const { isDesktop } = useResponsive();
  const { shouldShowQuickstart } = useDesignerFirstRun();
  const { chooserSeen } = store.useFlags();
  const [variant, setVariant] = useState<FirstVisitChooserVariant | null>(null);

  const eligible =
    newLanding && isDesktop && shouldShowQuickstart && !chooserSeen && !isDevRuntime();

  useEffect(() => {
    if (!eligible || variant !== null) return;
    let active = true;
    void getFirstVisitChooserVariant().then((resolved) => {
      if (active) setVariant(resolved);
    });
    return () => {
      active = false;
    };
  }, [eligible, variant]);

  const markChooserSeen = useCallback(() => {
    store.setFlag('chooserSeen');
  }, []);

  const arm: FirstVisitChooserArm = eligible ? (variant ?? 'pending') : 'none';
  return { arm, markChooserSeen };
}
