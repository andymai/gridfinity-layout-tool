import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { WAIT_MINUTES } from './wake.core.ts';

interface Workflow {
  on?: {
    pull_request_target?: { types?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { default?: string; options?: string[] }> };
  };
  'run-name'?: string;
  concurrency?: { group?: string };
  jobs: Record<
    string,
    {
      needs?: string | string[];
      if?: string;
      permissions?: Record<string, string>;
      environment?: { name?: string; deployment?: boolean };
      env?: Record<string, string>;
      outputs?: Record<string, string>;
      steps?: {
        name?: string;
        id?: string;
        if?: string;
        uses?: string;
        'continue-on-error'?: boolean;
        shell?: string;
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

  it('gives the agent a token that can only read', () => {
    for (const job of ['work', 'work-fallback']) {
      expect(new Set(Object.values(worker.jobs[job].permissions ?? {}))).toEqual(new Set(['read']));
    }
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

describe('the events that let new tickets start again after an old PR', () => {
  const dispatcher = workflow('factory-dispatch.yml');

  it('start the dispatcher when a PR into main closes or gets a label', () => {
    expect(dispatcher.on?.pull_request_target).toEqual({
      types: ['closed', 'labeled'],
      branches: ['main'],
    });
  });

  it('are not lost to a comment on a PR, which gets its own concurrency group', () => {
    expect(dispatcher.concurrency?.group).toBe(
      "factory-dispatch${{ github.event.issue.pull_request && format('-skip-{0}', github.run_id) || '' }}"
    );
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

describe('the worker step that stops services before the agent', () => {
  const NAME = 'Stop services that the agent does not need';
  const { work, 'work-fallback': workFallback } = workflow('factory-worker.yml').jobs;
  const run = work?.steps?.find((step) => step.name === NAME)?.run;

  /** Runs the step with only stand-ins on the PATH. `answers` starts the one command that still works. */
  function runStep({ unit = '', status = 0, answers = 'none' }) {
    const dir = mkdtempSync(join(tmpdir(), 'factory-services-'));
    const reply = (name: string) => `case "${name} $*" in "$ANSWERS"*) exit 0 ;; esac\nexit 1`;
    try {
      for (const [tool, body] of [
        ['id', 'echo runner'],
        ['tee', ':'],
        ['sudo', `[ "$1" = -n ] || exec "$@"\n${reply('sudo')}`],
        [
          'systemctl',
          `[ "$1 $2" = "stop $UNIT" ] && exit "$STATUS"\n[ "$1" = stop ] && exit 0\n${reply('systemctl')}`,
        ],
        ['docker', reply('docker')],
        ['bash', reply('bash')],
      ]) {
        writeFileSync(join(dir, tool), `#!/bin/sh\n${body}\n`);
        chmodSync(join(dir, tool), 0o755);
      }
      const result = spawnSync('/bin/bash', ['-e', '-c', run ?? 'exit 99'], {
        env: { PATH: dir, UNIT: unit, STATUS: String(status), ANSWERS: answers },
        encoding: 'utf8',
      });
      return { status: result.status, output: result.stdout };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each([
    ['work', work],
    ['work-fallback', workFallback],
  ])('comes directly before the agent in %s', (_name, job) => {
    const names = (job?.steps ?? []).map((step) => step.name);
    expect(names.filter((name) => name === NAME)).toHaveLength(1);
    expect(names.indexOf(NAME)).toBe(names.indexOf('Run the agent') - 1);
  });

  it('goes on when each service stops', () => {
    expect(runStep({})).toEqual({ status: 0, output: '' });
  });

  it.each(['docker.socket', 'sshd-unix-local.socket', 'user@runner.service'])(
    'goes on when the image does not have %s',
    (unit) => {
      expect(runStep({ unit, status: 5 })).toEqual({ status: 0, output: '' });
    }
  );

  it('fails when a unit does not stop', () => {
    expect(runStep({ unit: 'ssh.service', status: 1 }).status).toBe(1);
  });

  it.each([
    'sudo -n true',
    'docker info',
    'systemctl --user show-environment',
    'systemctl is-active',
    'bash -c',
  ])('fails when "%s" still answers', (answers) => {
    const { status, output } = runStep({ answers });
    expect(status).toBe(1);
    expect(output).toContain(`::error::`);
    expect(output).toContain(answers);
  });
});

describe('the fallback account', () => {
  const ROOT = join(import.meta.dirname, '../..');
  const LIMITED = [
    { type: 'assistant', error: 'rate_limit' },
    { type: 'result', subtype: 'success', is_error: true, result: "You've hit your weekly limit" },
  ];
  const KEEP = 'Keep a copy of Node and the factory scripts';
  const { work, 'work-fallback': workFallback, publish } = workflow('factory-worker.yml').jobs;
  const triage = workflow('factory-intake.yml').jobs.triage?.steps ?? [];
  const step = (steps: typeof triage, name: string) => steps.find((s) => s.name === name);
  const agents = [
    ['the worker', step(work?.steps ?? [], 'Check for a usage limit')],
    ['intake', step(triage, 'Check for a usage limit')],
  ] as const;

  function check(
    run: string | undefined,
    { messages = LIMITED as unknown, result = '', account = 'main' }
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'factory-limit-'));
    try {
      const output = join(dir, 'output');
      const file = join(dir, 'execution.json');
      writeFileSync(output, '');
      if (messages !== null) writeFileSync(file, JSON.stringify(messages));
      if (result) writeFileSync(join(dir, 'result.json'), result);
      const script = (run ?? 'exit 1')
        .replace('/usr/lib/factory/node', '"$NODE"')
        .replace('/usr/lib/factory/scripts/', 'scripts/factory/');
      const { status } = spawnSync('/bin/bash', ['-e', '-c', script], {
        cwd: ROOT,
        env: {
          PATH: process.env.PATH,
          GITHUB_REPOSITORY_OWNER: 'andymai',
          GITHUB_OUTPUT: output,
          EXECUTION_FILE: file,
          FACTORY_DIR: dir,
          CLAUDE_ACCOUNT: account,
          NODE: process.execPath,
        },
        encoding: 'utf8',
      });
      return { status, output: readFileSync(output, 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each(agents)('takes over from %s at a usage limit', (_name, limit) => {
    expect(limit?.id).toBe('limit');
    expect(check(limit?.run, {})).toMatchObject({ status: 0, output: 'limited=true\n' });
  });

  it.each(agents)('stays out after another failure of %s', (_name, limit) => {
    const messages = [{ type: 'result', is_error: true, result: 'API Error: 500' }];
    expect(check(limit?.run, { messages })).toMatchObject({ status: 0, output: '' });
  });

  it('lets the task wait when the fallback account cannot work either', () => {
    const limit = step(workFallback?.steps ?? [], 'Check for a usage limit');
    expect(limit?.if).toBe("steps.agent.outcome == 'failure'");
    const limited = { status: 0, output: 'limited=true\n' };
    expect(check(limit?.run, { account: 'fallback' })).toMatchObject(limited);
    // Without the secret, the agent does not start and leaves no session.
    expect(check(limit?.run, { account: 'fallback', messages: null })).toMatchObject(limited);
    expect(check(limit?.run, { messages: null })).toMatchObject({ status: 0, output: '' });
    const open = step(publish?.steps ?? [], 'Open the PR and report on the issue');
    expect(open?.env).toMatchObject({
      FACTORY_LIMITED: '${{ needs.work-fallback.outputs.limited }}',
      FACTORY_RUNNER_OUTDATED:
        '${{ needs.work-fallback.outputs.outdated || needs.work.outputs.outdated }}',
    });
    expect(step(work?.steps ?? [], 'Check the runner branch')?.run).toContain('outdated=true');
  });

  it('keeps work that was ready before the limit', () => {
    const result = JSON.stringify({ status: 'ready' });
    expect(check(agents[0][1]?.run, { result })).toMatchObject({ status: 0, output: '' });
  });

  it('runs the same work in a clean job, with only the token changed', () => {
    const steps = (job: typeof work) =>
      (job?.steps ?? []).map((s) =>
        s.name === 'Run the agent' ? { ...s, with: { ...s.with, claude_code_oauth_token: '' } } : s
      );
    expect(steps(workFallback)).toEqual(steps(work));
    expect(workFallback?.outputs).toEqual(work?.outputs);
    expect(workFallback?.needs).toBe('work');
    expect(workFallback?.if).toContain("needs.work.outputs.limited == 'true'");
    expect(work?.env?.CLAUDE_ACCOUNT).toBe('main');
    expect(workFallback?.env).toEqual({ ...work?.env, CLAUDE_ACCOUNT: 'fallback' });
  });

  it('gives each worker job only its own token', () => {
    const tokens = (job: typeof work) => JSON.stringify(job).match(/CLAUDE_CODE_OAUTH_TOKEN\w*/g);
    expect(tokens(work)).toEqual(['CLAUDE_CODE_OAUTH_TOKEN']);
    expect(tokens(workFallback)).toEqual(['CLAUDE_CODE_OAUTH_TOKEN_FALLBACK']);
  });

  it('runs no script from the work tree after the agent', () => {
    for (const steps of [work?.steps ?? [], workFallback?.steps ?? []]) {
      const names = steps.map((s) => s.name);
      const after = steps.slice(names.indexOf('Run the agent') + 1);
      expect(
        after.filter((s) => /(?<!\/usr\/lib\/factory\/)scripts\/|pnpm/.test(s.run ?? ''))
      ).toEqual([]);
      expect(after.filter((s) => s.uses?.startsWith('./'))).toEqual([]);
      // setup-pnpm installs the Node version that runs the .ts files.
      const setup = steps.findIndex((s) => s.uses === './.github/actions/setup-pnpm');
      expect(setup).toBeGreaterThan(-1);
      expect(names.indexOf(KEEP)).toBeGreaterThan(setup);
      expect(names.indexOf(KEEP)).toBeLessThan(names.indexOf('Start the work branch'));
      for (const name of ['Report the session', 'Check for a usage limit']) {
        expect(step(steps, name)?.run).toMatch(
          /\s\/usr\/lib\/factory\/node \/usr\/lib\/factory\/scripts\/factory\.ts (session|limit) /
        );
      }
    }
  });

  it('gives the steps after the agent none of its environment', () => {
    for (const steps of [work?.steps ?? [], workFallback?.steps ?? []]) {
      const after = steps.slice(steps.findIndex((s) => s.name === 'Run the agent') + 1);
      expect(after.length).toBeGreaterThan(3);
      for (const s of after) {
        expect(s.env, s.name ?? s.uses).toMatchObject({
          BASH_ENV: '',
          LD_AUDIT: '',
          LD_LIBRARY_PATH: '',
          LD_PRELOAD: '',
          NODE_EXTRA_CA_CERTS: '',
          OPENSSL_CONF: '',
        });
        if (s.run === undefined) continue;
        // -p also drops the options and the functions that the environment sets.
        expect(s.shell, s.name).toBe('/usr/bin/bash --noprofile --norc -p -eo pipefail {0}');
        if (s.run.trim() !== 'exit 1') expect(s.run).toContain('/usr/bin/env -i ');
      }
    }
  });

  it('declares a shell that bash can start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-shell-'));
    try {
      const script = join(dir, 'step.sh');
      writeFileSync(script, 'echo ran\n');
      const shell = step(work?.steps ?? [], 'Bundle the commits')?.shell ?? '';
      const options = shell.replace('{0}', script).split(' ').slice(1);
      // macOS has no /usr/bin/bash.
      const { status, stdout, stderr } = spawnSync('/bin/bash', options, {
        env: {},
        encoding: 'utf8',
      });
      expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: 'ran\n', stderr: '' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bundles the new commits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-bundle-'));
    const git = (...args: string[]): string =>
      spawnSync(
        'git',
        [
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@example.com',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { cwd: dir, encoding: 'utf8' }
      ).stdout.trim();
    const bundle = (start: string): { status: number | null; exists: boolean } => {
      const { status } = spawnSync(
        '/bin/bash',
        ['-e', '-c', step(work?.steps ?? [], 'Bundle the commits')?.run ?? 'exit 1'],
        {
          cwd: dir,
          env: { FACTORY_DIR: join(dir, 'out'), FACTORY_BRANCH: 'work', START_SHA: start },
        }
      );
      return { status, exists: existsSync(join(dir, 'out/work.bundle')) };
    };
    try {
      git('init', '--quiet', '--initial-branch=work');
      git('commit', '--quiet', '--allow-empty', '-m', 'start');
      const start = git('rev-parse', 'HEAD');
      expect(bundle(start)).toEqual({ status: 0, exists: false });
      git('commit', '--quiet', '--allow-empty', '-m', 'work');
      expect(bundle(start)).toEqual({ status: 0, exists: true });
      expect(git('bundle', 'list-heads', 'out/work.bundle')).toBe(
        `${git('rev-parse', 'HEAD')} refs/heads/work`
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('the kept copy of Node and the scripts', () => {
    /** Runs the step in a folder of the test, with a stand-in for sudo and for the owner that stat reads. */
    function keep({ owner = 'root', mode = 0o555 }) {
      const dir = mkdtempSync(join(tmpdir(), 'factory-keep-'));
      try {
        const bin = join(dir, 'bin');
        const lib = join(dir, 'lib');
        mkdirSync(bin);
        mkdirSync(lib);
        for (const [tool, body] of [
          ['sudo', 'exec "$@"'],
          ['stat', `echo ${owner}`],
        ]) {
          writeFileSync(join(bin, tool), `#!/bin/sh\n${body}\n`);
          chmodSync(join(bin, tool), 0o755);
        }
        const script = (step(work?.steps ?? [], KEEP)?.run ?? 'exit 1')
          .replaceAll('/usr/lib/factory', join(lib, 'factory'))
          .replace(
            'for dir in / /usr /usr/lib ',
            `chmod ${mode.toString(8)} ${join(lib, 'factory/scripts')} ${join(lib, 'factory')}\nfor dir in `
          );
        const { status, stdout } = spawnSync('/bin/bash', ['-e', '-c', script], {
          cwd: ROOT,
          env: { PATH: `${bin}:${process.env.PATH}` },
          encoding: 'utf8',
        });
        const copied = spawnSync(
          join(lib, 'factory/node'),
          [join(lib, 'factory/scripts/factory.ts'), 'session', join(dir, 'none.json')],
          { cwd: dir, env: { GITHUB_REPOSITORY_OWNER: 'andymai' }, encoding: 'utf8' }
        );
        return { status, stdout, copied: copied.stdout };
      } finally {
        spawnSync('/bin/chmod', ['-R', 'u+w', dir]);
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('runs on its own', () => {
      const { status, copied } = keep({});
      expect(status).toBe(0);
      expect(copied).toContain('The agent left no execution file.');
    });

    it.each([
      ['belongs to another user', { owner: 'runner', mode: 0o555 }],
      ['is open for writing', { owner: 'root', mode: 0o755 }],
    ])('stops the run when a folder %s', (_name, folder) => {
      const { status, stdout } = keep(folder);
      expect(status).toBe(1);
      expect(stdout).toContain('::error::');
    });
  });

  it('always says whether main was merged, so no value of the first job stands in', () => {
    expect(step(work?.steps ?? [], 'Start the work branch')?.run).toContain(
      'echo "merged_main=${MERGE_MAIN:-false}" >> "$GITHUB_OUTPUT"'
    );
  });

  it('publishes what the fallback job made', () => {
    expect(publish?.needs).toEqual(['work', 'work-fallback']);
    const env = step(publish?.steps ?? [], 'Open the PR and report on the issue')?.env;
    for (const [name, output] of [
      ['FACTORY_START_SHA', 'start_sha'],
      ['FACTORY_MERGED_MAIN', 'merged_main'],
      ['FACTORY_BASE_SHA', 'base_sha'],
    ]) {
      expect(env?.[name]).toBe(
        `\${{ needs.work-fallback.outputs.${output} || needs.work.outputs.${output} }}`
      );
    }
  });

  it('triages again with the same prompt and settings', () => {
    const first = step(triage, 'Triage the report');
    const second = step(triage, 'Triage the report on the fallback account');
    expect(second?.if).toBe("steps.limit.outputs.limited == 'true'");
    expect(second?.env).toEqual({ CLAUDE_ACCOUNT: 'fallback' });
    expect(first?.env).toBeUndefined();
    expect({ uses: second?.uses, with: second?.with }).toEqual({
      uses: first?.uses,
      with: first?.with,
    });
    expect(first?.with?.claude_code_oauth_token).toBe(
      "${{ env.CLAUDE_ACCOUNT != 'fallback' && secrets.CLAUDE_CODE_OAUTH_TOKEN || secrets.CLAUDE_CODE_OAUTH_TOKEN_FALLBACK }}"
    );
  });
});

describe('the token that opens a PR as a person', () => {
  it('reaches only the step that opens the PR', () => {
    const { publish, ...others } = workflow('factory-worker.yml').jobs;
    expect(JSON.stringify(others)).not.toContain('FACTORY_PR_TOKEN');
    const holders = (publish?.steps ?? []).filter((s) =>
      JSON.stringify(s).includes('FACTORY_PR_TOKEN')
    );
    expect(holders.map((s) => s.name)).toEqual(['Open the PR and report on the issue']);
    expect(holders[0]?.env?.FACTORY_PR_TOKEN).toBe('${{ secrets.FACTORY_PR_TOKEN }}');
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
    expect(prompt).toContain('`src/shared/utils` is the exception');
  });
});

describe('the commands of the worker prompt', () => {
  const ROOT = join(import.meta.dirname, '../..');
  const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
  const prompt = read('.github/factory/worker-prompt.md');
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

  it('are scripts that exist', () => {
    const names = [...prompt.matchAll(/pnpm run ([a-z][\w:-]*)/g)].map(([, name]) => name ?? '');
    expect(names).toEqual(expect.arrayContaining(['check:commit', 'check:size']));
    expect(names.filter((name) => scripts[name] === undefined)).toEqual([]);
  });

  it.each([
    [0, 'pnpm run build\npnpm run size:check\n', ''],
    [1, 'pnpm run build\n', 'line 50\n'],
  ])('measure the bundle only after a build that ends with %i', (exit, calls, end) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-size-'));
    try {
      writeFileSync(
        join(dir, 'pnpm'),
        `#!/bin/sh\necho "pnpm $*" >> '${dir}/calls'\n[ "$2" != build ] || { seq -f 'line %g' 50; exit ${exit}; }\n`,
        { mode: 0o755 }
      );
      const { status, stdout } = spawnSync('sh', ['-c', scripts['check:size'] ?? 'exit 9'], {
        env: { PATH: `${dir}:${process.env.PATH}` },
        encoding: 'utf8',
      });
      expect(status).toBe(exit);
      expect(readFileSync(join(dir, 'calls'), 'utf8')).toBe(calls);
      expect(stdout.slice(-8)).toBe(end);
      expect(stdout).not.toContain('line 1\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('run each check of the pre-commit hook, because the worker has no hook', () => {
    expect(scripts['check:commit']).toBe('LINT_STAGED_FLAGS=--no-stash sh -e .husky/pre-commit');
    expect(read('.husky/pre-commit')).toMatch(/^pnpm exec lint-staged \$LINT_STAGED_FLAGS$/m);
    expect(read('.husky/pre-commit')).toContain('pnpm run check:code-ratchet:staged');
    expect(read('pnpm-workspace.yaml')).toMatch(/^ignoreScripts: true$/m);
  });
});

describe.each(['factory-reviewer', 'factory-rule-reviewer'])('the review by %s', (name) => {
  const ROOT = join(import.meta.dirname, '../..');
  const file = readFileSync(join(ROOT, `.claude/agents/${name}.md`), 'utf8');
  const head = load(/^---\n([\s\S]*?)\n---\n/.exec(file)?.[1] ?? '') as Record<string, string>;
  const prompt = readFileSync(join(ROOT, '.github/factory/worker-prompt.md'), 'utf8');

  it('is one call in the foreground, beside the other one, with a fixed prompt', () => {
    expect(head.name).toBe(name);
    expect(prompt.match(/Call the Agent tool/g)).toHaveLength(1);
    expect(prompt).toContain(
      'Call the Agent tool two times in one message, with subagent_type "factory-reviewer" and "factory-rule-reviewer". In each call, set run_in_background false, and use exactly this prompt: "Review the change on this branch."'
    );
  });

  it('gives the reviewer the diff in the file that it reads', () => {
    const output = /git diff main\.\.\.HEAD --output=(\S+)`/.exec(prompt)?.[1];
    expect(output).toBeDefined();
    expect(file).toContain(`\`${output}\``);
  });

  it('gives the reviewer only tools that read', () => {
    expect(head.tools?.split(', ').sort()).toEqual(['Glob', 'Grep', 'Read']);
  });

  it('stops a reviewer that never ends, and does not start it again', () => {
    expect(Number(head.maxTurns)).toBeGreaterThan(0);
    expect(prompt).toContain('do not continue one with SendMessage');
    expect(prompt).toContain('stopped at its turn limit, go on without that review');
    expect(prompt).toContain(
      'In a fix round (the brief starts with "Fix round"), call only the "factory-rule-reviewer".'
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

  it('permits each command of the worker prompt, also after a pipe', () => {
    const prompt = readFileSync(
      join(import.meta.dirname, '../../.github/factory/worker-prompt.md'),
      'utf8'
    );
    const parts = [...prompt.matchAll(/`((?:pnpm|git) [^`]+)`/g)].flatMap(([, command = '']) =>
      command.split(/ \| (?=[a-z])/)
    );
    expect(parts).toContain("rg '^\\+\\s*(//|/\\*|\\*)'");
    expect(parts.filter((part) => !commands.some((c) => part.startsWith(`${c} `)))).toEqual([]);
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

describe.each(['factory-timer.yml', 'release-timer.yml'])('the wait of %s', (file) => {
  const { on, jobs } = workflow(file);

  it('takes each length that the plan can give', () => {
    const wait = on?.workflow_dispatch?.inputs?.wait;
    expect(wait?.options).toEqual(WAIT_MINUTES.map(String));
    expect(wait?.options).toContain(wait?.default);
  });

  it('is in an environment, so it uses no runner and starts no deployment event', () => {
    expect(jobs.wake.environment).toEqual({
      name: 'timer-${{ inputs.wait }}',
      deployment: false,
    });
  });
});
