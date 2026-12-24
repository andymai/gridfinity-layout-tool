import type { RefObject } from 'react';
import { useTranslation } from '@/i18n';
import type { NameTagHandle } from '@/shared/components/preview/parts/NameTag';
import { NameTag } from '@/shared/components/preview/parts/NameTag';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { usePlateParts } from '../../hooks/usePlateParts';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { platePartName } from './platePartName';

/** The name of the part under the pointer, beside the pointer. */
export function PlatePartNameTag({
  handle,
  params,
}: {
  readonly handle: RefObject<NameTagHandle | null>;
  readonly params: ResolvedBaseplateParams;
}) {
  const t = useTranslation();
  // The bar of the selected part has its name.
  const key = useBaseplatePageStore((s) =>
    hoveredPart(s) === selectedPart(s) ? null : hoveredPart(s)
  );
  const part = usePlateParts(params).find((p) => p.key === key);
  return <NameTag handle={handle} name={part && platePartName(part, t)} />;
}
