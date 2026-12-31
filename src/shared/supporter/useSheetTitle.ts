import { useTranslation } from '@/i18n';
import { useSupporterNow } from './supporterStore';

/** The title of the Supporter sheet, which is also the name of a control that opens it. */
export function useSheetTitle(): string {
  const t = useTranslation();
  const has = useSupporterNow('traces').until !== null;
  return t(has ? 'supporter.sheet.titleMore' : 'supporter.sheet.title');
}
