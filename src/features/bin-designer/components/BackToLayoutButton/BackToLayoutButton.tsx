import { useCallback } from 'react';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useDesignOriginStore } from '@/core/store/designOrigin';
import type { DesignOrigin } from '@/core/store/designOrigin';
import { Button } from '@/design-system';
import { ArrowLeftIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import {
  dispatchSyntheticPopstate,
  isDesignerPath,
  useDesignerRouting,
} from '@/shared/hooks/useDesignerRouting';
import { useFocusBin } from '@/shared/hooks/useFocusBin';
import { trackDesignHandoff } from '@/shared/analytics/posthog/handoffEvents';
import { useDesignerStore } from '../../store/designer';

function useOriginLayoutName(origin: DesignOrigin | null): string | null {
  const openName = useLayoutStore((s) =>
    origin !== null && s.activeLayoutId === origin.layoutId ? s.layout.name : null
  );
  const storedName = useLibraryStore((s) =>
    origin === null
      ? null
      : (s.library.entries.find((entry) => entry.id === origin.layoutId)?.name ?? null)
  );
  return openName ?? storedName;
}

interface BackToLayoutButtonProps {
  readonly compact?: boolean;
}

export function BackToLayoutButton({ compact = false }: BackToLayoutButtonProps) {
  const t = useTranslation();
  const origin = useDesignOriginStore((s) => s.origin);
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  const layoutName = useOriginLayoutName(origin);
  const focusBin = useFocusBin();
  const { navigateToPlanner } = useDesignerRouting();

  const goBack = useCallback(
    async (from: DesignOrigin) => {
      await focusBin(from.layoutId, from.binId);
      // A failed switch leaves another layout open, and the grid would show that one.
      if (useLayoutStore.getState().activeLayoutId !== from.layoutId) return;
      trackDesignHandoff('back_to_layout');
      // A switch pushes the layout's own address, so one Back still returns to the design.
      if (isDesignerPath()) navigateToPlanner();
      else dispatchSyntheticPopstate();
    },
    [focusBin, navigateToPlanner]
  );

  if (
    origin === null ||
    origin.designId === null ||
    origin.designId !== currentDesignId ||
    layoutName === null
  ) {
    return null;
  }

  const label = t('binDesigner.backToLayout', { name: layoutName });
  // The tablet header needs its width for the design name, so it shows the arrow only.
  if (compact) {
    return (
      <Button
        variant="ghost"
        iconOnly
        onClick={() => void goBack(origin)}
        aria-label={label}
        title={label}
        className="flex-shrink-0 text-content-secondary hover:text-content"
      >
        <ArrowLeftIcon size="sm" />
      </Button>
    );
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void goBack(origin)}
      aria-label={label}
      title={label}
      leftIcon={<ArrowLeftIcon size="sm" />}
      // It gives up its width before the design name does.
      className="min-w-0 max-w-[8rem] shrink-[4] font-normal xl:max-w-[12rem] text-content-secondary hover:text-content"
    >
      <span className="truncate">{layoutName}</span>
    </Button>
  );
}
