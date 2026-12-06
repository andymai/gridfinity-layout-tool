import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import type { PlanInput } from '@/shared/plan/planInput';
import type { PlanLayoutOutput, ToolContext } from '../contract/tool';
import { runPlanLayout } from './planLayout';

export interface PlanForSave {
  readonly output: PlanLayoutOutput;
  /** Null when the plan was refused. */
  readonly layout: Layout | null;
}

export function planForSave(input: PlanInput, context: ToolContext): PlanForSave {
  const built = buildPlanLayout(input);
  const output = runPlanLayout(input, context, built);
  return { output, layout: !output.isError && isOk(built) ? built.value.layout : null };
}
