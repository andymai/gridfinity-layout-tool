import { useSettingsStore } from '@/core/store/settings';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { trackAskAiClosedUnasked } from '@/shared/analytics/posthog/events';
import type { AskAiClosedUnasked } from '@/shared/analytics/posthog/events';
import type { AskAiWay } from '@/shared/askAi/askAiEntry';

interface AskAiVisit {
  opened: { readonly way: AskAiWay; readonly tool: AskAiMode; readonly at: number } | null;
  asked: boolean;
  shown: AskAiClosedUnasked['state'];
}

export const askAiVisit: AskAiVisit = { opened: null, asked: false, shown: 'loading' };

export function startVisit(way: AskAiWay, tool: AskAiMode): void {
  if (useSettingsStore.getState().settings.analyticsEnabled) {
    askAiVisit.opened = { way, tool, at: Date.now() };
  }
}

export function endVisit(end: AskAiClosedUnasked['end']): void {
  const { opened, asked, shown: state } = askAiVisit;
  askAiVisit.opened = null;
  if (opened === null || asked) return;
  const { way, tool, at } = opened;
  const seconds = Math.floor((Date.now() - at) / 1000);
  trackAskAiClosedUnasked({ way, tool, seconds, end, state });
}
