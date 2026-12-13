import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

interface Workflow {
  'run-name'?: string;
  concurrency?: { group?: string };
  jobs: Record<
    string,
    {
      steps?: {
        name?: string;
        id?: string;
        run?: string;
        env?: Record<string, string>;
        with?: Record<string, string>;
      }[];
    }
  >;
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

describe('the worker step that installs subprocess isolation', () => {
  const run = Object.values(workflow('factory-worker.yml').jobs)
    .flatMap((job) => job.steps ?? [])
    .find((step) => step.name === 'Install subprocess isolation')?.run;
  const dirs: string[] = [];
  const BOTH = ['bwrap', 'socat'] as const;

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const executable = (path: string, body: string): void => {
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
  };

  /** Runs the step with stand-ins for sudo and apt-get, which log each call. */
  function runStep(apt: { update: boolean; install: boolean; tools: readonly string[] }) {
    const dir = mkdtempSync(join(tmpdir(), 'factory-isolation-'));
    dirs.push(dir);
    const bin = join(dir, 'bin');
    const tools = join(dir, 'tools');
    mkdirSync(bin);
    mkdirSync(tools);
    const log = join(dir, 'apt.log');
    executable(join(bin, 'sudo'), 'exec "$@"');
    executable(join(bin, 'sleep'), ':');
    executable(join(bin, 'sysctl'), ':');
    executable(
      join(bin, 'apt-get'),
      `echo "$1" >> '${log}'\n[ "$1" = update ] && exit ${apt.update ? 0 : 100}\nexit ${apt.install ? 0 : 100}`
    );
    for (const tool of apt.tools) executable(join(tools, tool), ':');
    const script = join(dir, 'step.sh');
    writeFileSync(script, run ?? '');
    const result = spawnSync('/bin/bash', ['-e', script], {
      env: { PATH: `${bin}:${tools}` },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    return { status: result.status, calls, output: result.stdout };
  }

  it('goes on to the install when every update fails', () => {
    const { status, calls } = runStep({ update: false, install: true, tools: BOTH });
    expect(status).toBe(0);
    expect(calls).toEqual(['update', 'update', 'update', 'install']);
  });

  it('stops trying once a command works', () => {
    const { status, calls } = runStep({ update: true, install: true, tools: BOTH });
    expect(status).toBe(0);
    expect(calls).toEqual(['update', 'install']);
  });

  it('fails when the install keeps failing', () => {
    const { status, calls } = runStep({ update: true, install: false, tools: [] });
    expect(status).not.toBe(0);
    expect(calls).toEqual(['update', 'install', 'install', 'install']);
  });

  it.each(BOTH)('fails when only %s is missing after the install', (missing) => {
    const tools = BOTH.filter((tool) => tool !== missing);
    const { status, output } = runStep({ update: true, install: true, tools });
    expect(status).not.toBe(0);
    expect(output).toContain('bubblewrap or socat is not installed');
  });
});

describe('the worker prompt', () => {
  const ROOT = join(import.meta.dirname, '../..');
  const steps = Object.values(workflow('factory-worker.yml').jobs).flatMap(
    (job) => job.steps ?? []
  );
  const index = (name: string): number => steps.findIndex((step) => step.name === name);
  const read = steps[index('Read the worker prompt')];

  it('comes from the prompt file, read before a fix round switches to the PR branch', () => {
    expect(read?.id).toBe('prompt');
    expect(index('Read the worker prompt')).toBeLessThan(index('Start the work branch'));
    expect(steps.find((step) => step.name === 'Run the agent')?.with?.prompt).toBe(
      '${{ steps.prompt.outputs.text }}'
    );
  });

  it('writes the whole file as one step output', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-prompt-'));
    try {
      const output = join(dir, 'output');
      writeFileSync(output, '');
      const result = spawnSync('/bin/bash', ['-e', '-c', read?.run ?? 'exit 1'], {
        cwd: ROOT,
        env: { PATH: process.env.PATH, GITHUB_OUTPUT: output },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      const [, , text] = /^text<<(\w+)\n([\s\S]*)\n\1\n$/.exec(readFileSync(output, 'utf8')) ?? [];
      expect(text).toBe(
        readFileSync(join(ROOT, '.github/factory/worker-prompt.md'), 'utf8').replace(/\n$/, '')
      );
      expect(text).toContain('You are daiku-kun');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lists added comment lines with a command that a markdown formatter left intact', () => {
    const prompt = readFileSync(join(ROOT, '.github/factory/worker-prompt.md'), 'utf8');
    expect(prompt).toContain(
      "`git diff main...HEAD -- '*.ts' '*.tsx' '*.vue' | rg '^\\+\\s*(//|/\\*|\\*)'`"
    );
  });

  it('lists added relative imports under src with a command that a markdown formatter left intact', () => {
    const prompt = readFileSync(join(ROOT, '.github/factory/worker-prompt.md'), 'utf8');
    expect(prompt).toContain(
      "`git diff main...HEAD -- 'src/*.ts' 'src/*.tsx' | rg \"^\\+.*(from |import |import\\()'\\.{1,2}/\"`"
    );
  });
});

describe("the agent's allow list", () => {
  const agent = Object.values(workflow('factory-worker.yml').jobs)
    .flatMap((job) => job.steps ?? [])
    .find((step) => step.name === 'Run the agent');
  const rules =
    /--allowedTools "([^"]+)"/.exec(agent?.with?.claude_args ?? '')?.[1].split(',') ?? [];
  const BASH_RULE = /^Bash\((.+):\*\)$/;
  const commands = rules.flatMap((rule) => BASH_RULE.exec(rule)?.[1] ?? []);
  const tool = (command: string): string => command.split(' ')[0] ?? '';

  it('holds only workspace edits and command prefixes', () => {
    expect(commands.length).toBeGreaterThan(0);
    expect(rules.filter((rule) => rule !== 'Edit(./**)' && !BASH_RULE.test(rule))).toEqual([]);
  });

  it('keeps git local', () => {
    const git = commands.filter((command) => tool(command) === 'git');
    expect(git.sort()).toEqual(
      ['add', 'commit', 'diff', 'log', 'mv', 'restore', 'rm', 'show', 'status']
        .map((subcommand) => `git ${subcommand}`)
        .sort()
    );
  });

  it('allows no network tool, shell, or interpreter', () => {
    for (const banned of ['gh', 'curl', 'wget', 'bash', 'sh', 'node', 'python3', 'env', 'npx']) {
      expect(commands.map(tool)).not.toContain(banned);
    }
  });
});
