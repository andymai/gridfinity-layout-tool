import type { BinDrawing } from '@/features/bin-designer/domain';
import type { DesignBinsData, DesignBinsInput } from '../contract/designBins';
import type { ToolContext, ToolOutput } from '../contract/tool';
import { runDesignBin } from './designBin';

export interface DesignBinsOutput extends ToolOutput<DesignBinsData> {
  /** The drawing of each design that the tool made, in the order of the results. */
  readonly drawings: readonly BinDrawing[];
}

/** Runs design_bin on each design. A design that the tool refuses does not stop the others. */
export async function runDesignBins(
  input: DesignBinsInput,
  context: ToolContext
): Promise<DesignBinsOutput> {
  const results: DesignBinsData['results'] = [];
  const drawings: BinDrawing[] = [];
  const parts: string[] = [];
  for (const [at, design] of input.designs.entries()) {
    const run = await runDesignBin(design, context);
    const made = !run.isError && run.data !== undefined;
    results.push({
      name: design.name,
      design: made ? (run.data ?? null) : null,
      refusal: made ? null : run.content,
    });
    if (made && run.drawing !== undefined) drawings.push(run.drawing);
    parts.push(
      `Design ${at + 1} of ${input.designs.length}, "${design.name}"${made ? '' : ', refused'}:\n${run.content}`
    );
  }
  const content = parts.join('\n\n');
  if (results.every((result) => result.design === null)) {
    return { isError: true, content, drawings: [] };
  }
  return { isError: false, content, drawings, data: { results } };
}
