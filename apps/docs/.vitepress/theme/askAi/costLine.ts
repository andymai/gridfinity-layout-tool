import { reactive } from 'vue';
import { costLineDue } from '@/agent/client/session';
import type { Exchange } from '@/agent/client/session';
import { captureDocsEvent } from '@/shared/analytics/posthog/docsPageViews';
import { createSupportAsks } from '@/shared/support/kofiAsk';

const SOURCE = 'docs_ask_cost_line';

export const COST_LINE =
  'One person builds this tool. Ask AI runs on a fixed monthly budget that supporters on Ko-fi pay for.';

const supportAsks = createSupportAsks();

/** The answers that the cost line follows, by exchange id. */
export const costLines: Set<number> = reactive(new Set<number>());

/** Run it in a watcher: it reads each exchange's status, so a finished answer runs it again. */
export function noteCostLines(exchanges: readonly Exchange[]): void {
  for (const exchange of exchanges) {
    if (!costLineDue(exchange)) continue;
    const { id } = exchange;
    void supportAsks(id).then((show) => {
      if (!show || costLines.has(id)) return;
      costLines.add(id);
      captureDocsEvent('ask_ai_support_shown', { source: SOURCE });
    });
  }
}

export const costLineClicked = (): void => captureDocsEvent('kofi_clicked', { source: SOURCE });
