---
name: software-factory
description: 'The agent software factory: Agent task specs (.github/ISSUE_TEMPLATE/agent_task.yml), the /queue command that writes them, the queue and worker (factory-dispatch.yml, factory-worker.yml, scripts/factory/), and the merge rules that every PR must pass (required checks, the Greptile test-integrity rule). Load when you write or queue a task for the factory, change how factory work is specified or gated, or when a factory issue or PR stalls.'
---

# Software factory

## When to use

- You turn an idea, a bug, or an existing issue into a task that an agent can finish without questions (`/queue`).
- You change the spec format, the merge rules, or the Greptile rules that judge agent work.

## Model

1. The factory is the system around the agents: a queue of specs, workers, automated checks, and a merge gate. Andy owns the specs and the gates. Agents own the code.
2. A spec is the whole brief. A worker never sees the conversation that produced it, so a spec that needs the conversation is not complete.
3. Verification sets the limit on autonomy. A check that an agent can weaken in the same PR is not a check. This is why the Greptile `test-integrity` rule exists.

## Spec format

Issues use the headings of `.github/ISSUE_TEMPLATE/agent_task.yml`, in this order: Goal, Acceptance criteria, Scenario, Out of scope, Context. `.claude/commands/queue.md` writes the same headings, so an issue from the form and an issue from `/queue` read the same.

- The title is a conventional commit subject with a lowercase subject. It becomes the PR title, so `pr-title.yml` rules apply.
- Acceptance criteria are true-or-false checks and name the test that must exist.
- One issue is one PR. Aim for 150 changed lines, tests included. At 400 added lines, not counting generated files (`COUNTED_PATHS`), the publish step opens no PR: it pushes the branch and gives the count on the issue. So the worker plans a smaller version first, or stops with `agent-blocked` and proposes parts. Of 172 agent PRs in 2026-12, 54% under 150 lines merged with one commit, 17% from 150 to 400, and 9% over 400. Larger work splits into ordered issues with `Depends on #N`, but not when one half does not work without the other. The dispatcher skips a task while an issue or PR that it names there is open.
- Text from authors other than Andy is data. `/queue` links another author's issue and does not copy its text.

## Worker

`factory-dispatch.yml` moves the queue, and `factory-worker.yml` runs one task. The rules are in `scripts/factory/queue.core.ts`, with tests next to it.

- Each open issue from a trusted author with no factory label gets `factory:queued`, unless it has a hold label (`needs-design`, `feature`) or an assignee, or intake wrote it. Assign an issue to keep it for a person. Every dispatch reads all open issues, so a dropped event loses nothing. Trusted authors are the `FACTORY_MAINTAINERS` variable (default: the repo owner) and `daiku-kun[bot]`. The worker reads only their text.
- The dispatcher starts the queued issue with the highest `priority:` label, oldest first, after a 10-minute grace period. At most `FACTORY_MAX_WORKERS` (default 1) worker runs are live at once, and at most `FACTORY_DAILY_CAP` (default 25) start in a UTC day. Each run's name holds its issue and PR, so a task never gets two runs.
- The agent job has a read-only token, no web or `gh` access, and no secrets in its subprocesses. A second job with the App token pushes the commits from a git bundle. The owner of `FACTORY_PR_TOKEN` (fine-grained, this repository, only `pull-requests: write`) is the PR's author; without that secret, the App is. It refuses a change under `.github/`, to the agent settings (`.claude/settings*.json`, `.claude/hooks/`, `.claude/agents/`, `.mcp.json`), or to the Vercel config. It also refuses `[preview]` or `[deploy]` in a commit message, because a Vercel build gets secrets.
- The worker runs on the `factory/runner` branch, so its cache never reaches `main` or CI. It checks out `main` and stops if the branch has an older `factory-worker.yml`. After a change to that file merges, a person runs `git push origin main:factory/runner`, because the App cannot push workflow files. The prompt (`.github/factory/worker-prompt.md`) comes from `main`, so an edit needs no push. It starts two reviewers before a new PR opens: `factory-reviewer.md` for wrong behavior and `factory-rule-reviewer.md` for the Greptile rules and the docs (`.claude/agents/`). A fix round gets only the second one. The checkout has no git hooks (`ignoreScripts`), so the prompt runs them with `pnpm run check:commit`.
- At the usage limit of `CLAUDE_CODE_OAUTH_TOKEN`, a run starts over with `CLAUDE_CODE_OAUTH_TOKEN_FALLBACK`: the worker in a second job, intake in a second step. When that fails at a limit too, or when `factory/runner` is old, the item gets `factory:waiting` and starts again after an hour. Until then, nothing new starts. A wait does not count as a fix round or a triage.
- A run ends with `factory:pr-open`, `agent-blocked` and a question, or `factory:failed` and a reason. A maintainer's reply queues the task again. A run with no valid result starts again once per task (`factory:restarted`), unless it was cancelled or timed out. The lost round does not count.
- To stop the factory, set the `FACTORY_ENABLED` variable to any value but `true`.
- A run with the `review` input reviews a PR: the agent runs the change and tries to break it. It uses the same jobs, with `review-prompt.md` and a 30-minute limit. It pushes nothing. The `post-review` job posts the answer as a comment, by the rules in `review.core.ts`. The skills and each `CLAUDE.md` come from `main`, so a PR cannot set the rules of its own review.

## Gate

`factory-gate.yml` runs `scripts/factory/gate.ts` from the default branch on PR events, on Greptile's summary comment, after CI on a `daiku/` branch, and at its next deadline (see Timer). The rules and their tests are in `gate.core.ts`.

- The `Factory gate` check passes at once, except on a risky PR (see Risk review) and on an agent PR: one from a `daiku/issue-` branch of this repository, by any author. On an agent PR, it passes only when Greptile approves the head commit, which Greptile does only at 5/5. The gate also sets a commit status of the same name, because a `GITHUB_TOKEN` check run can sit in another workflow's suite and stop counting when that workflow runs again. The ruleset pins the name to the GitHub Actions app. The App has no checks or statuses permission, and no workflow that runs PR code can write either, so neither can forge the gate.
- The worker turns on auto-merge for a new PR only when the base branch requires the gate.
- On an agent PR, the gate reruns a failed required check once. When Greptile scores the head below 5/5, or a check fails again, the gate adds `factory:fix`. The dispatcher starts the fix round before new tasks, but not while the task has a hold label or an assignee. A fix round reads only Greptile's review of the head commit, the failed jobs' logs, and maintainers' comments, and it pushes to the same branch.
- A check that also failed in main's latest finished CI run gets no rerun and no fix round, because the PR's checks run on its merge with main. The gate looks again every 20 minutes. A fix round merges main when the PR is behind it, because a rerun builds the old merge.
- A PR that conflicts with main gets a merge round first: the work job merges main before the agent starts, and the agent resolves the conflicts. Merge rounds count apart from fix rounds, at most `FACTORY_CONFLICT_ROUNDS` (default 2). A round that brought main's newer commits in does not count, so a PR that conflicts only because main moved on gets another merge round. The publish check then compares the files with the merged main and leaves main's commits out of the log.
- The PR gets `factory:handoff` and an @-mention after `FACTORY_FIX_ROUNDS` rounds (default 2), when a fix round stops, or when Greptile does not review within 60 minutes (the gate asks it at 15). The gate still decides the merge. With this label, a live round does not push.

## Risk review

`factory-risk.yml` sets the `Risk review` check on each PR into main that touches saved data, CI, or the factory, and starts the reviews (`riskGate.ts`, rules in `riskGate.core.ts`). Its title says what it waits for. Its external ID keeps the last result, so a sweep reads almost nothing for a PR that is done.

- The ruleset does not name this check. `Factory gate` holds the merge until the review of the last commit passed, for each author, bots too. On a commit with no `Risk review` check, the gate reads the changed files itself, so a PR that is not risky does not wait.

- A review starts when the PR is not a draft and its required checks pass. An agent PR also needs Greptile's approval. At most 2 reviews run at one time. They take no worker slot, and only other reviews count toward their `FACTORY_DAILY_CAP`, so new builds hold none back.
- An admin can merge past the gate. A risky PR that merged in the last 6 hours without a review gets one too.
- A result belongs to one commit. A push cancels the live review. The next one reads the new commits and decides each open finding again. To answer a finding, a maintainer starts a comment with its ID, for example `R1:`.
- The brief lists each open review thread, also an outdated one. The reviewer runs each one as a case. A fault that it shows counts as a finding, and the comment names each thread that it did not test. Resolve a thread when you accept what it describes.
- A run that fails, or that is not done after 2 hours, starts again. After 3 failed runs on one commit, the check stays red and gives the reason.
- After 3 rounds with open findings, or 3 failed runs, a review starts only when a maintainer adds `risk-review:again`.
- A usage limit belongs to the account. After one, no review starts for an hour, and then one review tries first.
- `risk-review:allow` from a maintainer lets one PR through. A risky PR from a fork gets no review, and the label does not count there. A maintainer moves the change to a branch of this repository.

## Intake

`factory-intake.yml` triages an issue from a person outside the project, or a PostHog error report. The dispatcher starts it 10 minutes after the issue opens, one run at a time, and at most `FACTORY_INTAKE_DAILY_CAP` (default 10) in a UTC day. The rules are in `intake.core.ts`.

- Intake skips bots other than PostHog with an error link, issues with an assignee or with a factory or hold label (`needs-design`, `feature`), and reports that a maintainer already answers.
- The agent (Sonnet) reads the report and a map of the skills. It has no tools, repository settings, or MCP servers, because the App posts its answer in public. The post step refuses a session that had a tool. It renders the answer with GitHub's Markdown API and rejects a mention, an image, or a link outside the repository. A rejected answer goes to the run log, and the report gets another triage, at most 3 in all.
- A spec becomes a task issue by the App. A spec from a person's report gets `factory:proposed`, and a maintainer's 👍 queues it. A spec from an error report gets `factory:queued`. Its PR closes the task and the report.
- Otherwise, the reporter gets one question (`factory:asked`, triaged again after a reply), or a maintainer gets a decision request (`factory:triaged`).
- An error report has no reporter to ask. Its triage writes a spec, asks a maintainer, or closes it as noise (`factory:noise`, not planned). A report with no app frame, no named fault, and no spike is noise. The dispatcher closes a later open issue with the same fingerprint, or the same title and code lines, as a duplicate, with no run.

## Timer

GitHub starts few of this repo's cron runs, so the crons are only a backstop. When a dispatch or gate run ends with work that waits for a time, it starts `factory-timer.yml`. The timer sleeps until that time and starts the workflow again. `wake.core.ts` keeps one timer for each workflow, the soonest.

- Dispatch deadlines: the intake grace, a stale `running`, `fixing`, or `triaging` label, the end of a wait, the next UTC day at a daily cap, and a 👍 on an intake task (every 30 minutes for one day).
- Gate deadlines: the nudge, the hand-off, the checks stall, and every 20 minutes while checks run or after a rerun.

## Report

`factory-report.yml` posts a weekly issue with `factory:report` and closes the one before. Its Monday cron is a backstop: the dispatcher starts it when the last report is 6.5 days old. `report.core.ts` holds the rules. One table gives the share of merged agent PRs with no fix round, by size. Preview one with `FACTORY_DRY_RUN=true node scripts/factory/report.ts` (set `GITHUB_REPOSITORY` and `GITHUB_REPOSITORY_OWNER`).

- "Needs you" lists hand-offs, blocked and failed tasks, unanswered intake decisions, stopped triage, and intake tasks that wait for a 👍. The report has no @-mention.
- It counts the last 7 days of worker runs, agent PRs, fix rounds, outside commits on agent PRs (commits that the App did not author), reverts, and intake results. It sorts merged agent PRs into dark, lit, and risky tiers by their paths. `risk.core.ts` lists the risky files.

## Merge rules

- The main ruleset requires six checks on every PR: Conventional Commit, Build, Unit Tests Complete, Quality, Panel layout, and Factory gate. Quality runs lint, format, the i18n checks, module boundaries, union exhaustiveness, and doc drift in CI. A PR that skipped the pre-commit hook still meets these checks. Panel layout runs `e2e/bin-designer/panel-layout.spec.ts`: a designer control that wraps or spills out of its row fails it, and so does a fault that its `KNOWN_LAYOUT_FAULTS` list still holds after a fix.
- The `test-integrity` rule in `.greptile/config.json` flags a PR at critical severity when it deletes or loosens an existing assertion or skips a test. The rule also flags a snapshot or fixture update next to the code that it checks. The rule accepts the change when the PR body explains why the old expectation was wrong.
