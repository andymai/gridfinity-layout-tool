import type { PreparedCall } from '@/agent/client/session';
import type { TFunction } from '@/i18n';
import type { DecisionRows } from '../store/askAiDecisions';
import { currentBaseplateChange, isBaseplateCall } from './baseplateCalls';
import type { BaseplateCallData } from './baseplateCalls';
import { isDesignCall } from './designCalls';
import type { DesignCallData } from './designCalls';
import { baseplateRows, designRows } from './settingRows';

/**
 * The rows of a design or baseplate card, for the Applied row that replaces
 * it. Take them before Apply writes, while they still differ from the live
 * settings. A change to another design or to pockets keeps no rows, since its
 * controls are not on screen.
 */
export function decisionRows(call: PreparedCall, t: TFunction): DecisionRows | undefined {
  if (isDesignCall(call)) {
    const data = call.data as DesignCallData | null;
    if (data?.target !== 'open' || data.pockets === true || (data.more?.length ?? 0) > 0) {
      return undefined;
    }
    const groups = designRows(data.changes, t);
    return groups.length > 0 ? { tool: 'designer', groups } : undefined;
  }
  if (isBaseplateCall(call)) {
    const current = currentBaseplateChange(call);
    const changes =
      current?.kind === 'preview'
        ? current.changes
        : ((call.data as BaseplateCallData | null)?.changes ?? []);
    const groups = baseplateRows(changes, t);
    return groups.length > 0 ? { tool: 'baseplate', groups } : undefined;
  }
  return undefined;
}
