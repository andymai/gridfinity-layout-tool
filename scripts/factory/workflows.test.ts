import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface Workflow {
  'run-name'?: string;
  concurrency?: { group?: string };
  jobs: Record<string, { steps?: { env?: Record<string, string> }[] }>;
}

const WORKFLOWS = join(import.meta.dirname, '../../.github/workflows');
const workflow = (file: string): Workflow =>
  load(readFileSync(join(WORKFLOWS, file), 'utf8')) as Workflow;

describe('the worker runs that heldTargets reads', () => {
  const worker = workflow('factory-worker.yml');

  it('names each run with its issue and, in a fix round, its PR', () => {
    expect(worker['run-name']).toContain('Factory worker #${{ inputs.issue }}');
    expect(worker['run-name']).toContain("format(', fix #{0}', inputs.pr)");
  });

  it('gives each issue its own concurrency group', () => {
    expect(worker.concurrency?.group).toBe('factory-worker-${{ inputs.issue }}');
  });

  it('passes the worker limit to the dispatcher', () => {
    const env = Object.values(workflow('factory-dispatch.yml').jobs).flatMap((job) =>
      (job.steps ?? []).map((step) => step.env ?? {})
    );
    expect(env.some((e) => e.FACTORY_MAX_WORKERS === '${{ vars.FACTORY_MAX_WORKERS }}')).toBe(true);
  });

  it('passes the merge round limit and the default branch to the gate', () => {
    const env = Object.values(workflow('factory-gate.yml').jobs).flatMap((job) =>
      (job.steps ?? []).map((step) => step.env ?? {})
    );
    expect(
      env.some(
        (e) =>
          e.FACTORY_CONFLICT_ROUNDS === '${{ vars.FACTORY_CONFLICT_ROUNDS }}' &&
          e.FACTORY_BASE_REF === '${{ github.event.repository.default_branch }}'
      )
    ).toBe(true);
  });
});
