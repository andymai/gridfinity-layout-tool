import type { Layout } from '@/core/types';
import { migrateLayoutFields } from '@/shared/utils/layoutMigration';
import { formatReadMyBaseplate, readMyBaseplateData } from '../contract/designReader';
import type { ReadMyBaseplateData } from '../contract/designReader';
import type { ToolOutput } from '../contract/tool';
import { summarizeBaseplate } from './baseplateSummary';
import { record, workable } from './storedLayouts';
import type { StoredLayout } from './storedLayouts';

const NONE =
  "From the maker's account.\nThe account has no layout with that id, or no reader can show its baseplate. Use an id from list_my_layouts.";

export function readStoredBaseplate(stored: StoredLayout | null): ToolOutput<ReadMyBaseplateData> {
  const layout = record(stored?.layout);
  let data: ReadMyBaseplateData = { baseplate: null };
  if (layout !== null && workable(layout)) {
    try {
      const baseplate = summarizeBaseplate(migrateLayoutFields(layout) as Layout);
      const checked = readMyBaseplateData.safeParse({ baseplate });
      if (checked.success) data = checked.data;
    } catch {
      data = { baseplate: null };
    }
  }
  return {
    isError: false,
    content: data.baseplate === null ? NONE : formatReadMyBaseplate(data),
    data,
  };
}
