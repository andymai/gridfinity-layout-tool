# Factory timer and report

## Timer

GitHub starts few of this repo's cron runs, so the crons are only a backstop. When a dispatch or gate run ends with work that waits for a time, it starts `factory-timer.yml`. The timer waits until that time and starts the workflow again. `wake.core.ts` keeps one timer for each workflow, the soonest. It waits in a GitHub environment (`timer-5` to `timer-300`, minutes), whose wait timer uses no runner. A new length needs an environment with that wait timer first. Without one, the job sleeps on a runner.

- Dispatch deadlines: the intake grace, a stale `running`, `fixing`, or `triaging` label, the end of a wait, the next UTC day at a daily cap, a 👍 on an intake task (every 30 minutes for one day), and an old PR that stops a task (every 30 minutes).
- Gate deadlines: the nudge, the hand-off, the checks stall, and every 20 minutes while checks run or after a rerun.

## Report

`factory-report.yml` posts a weekly issue with `factory:report` and closes the one before. Its Monday cron is a backstop: the dispatcher starts it when the last report is 6.5 days old. `report.core.ts` holds the rules. One table gives the share of merged agent PRs with no fix round, by size. Preview one with `FACTORY_DRY_RUN=true node scripts/factory/report.ts` (set `GITHUB_REPOSITORY` and `GITHUB_REPOSITORY_OWNER`).

- "Needs you" lists hand-offs, blocked and failed tasks, unanswered intake decisions, stopped triage, and intake tasks that wait for a 👍. The report has no @-mention.
- It counts the last 7 days of worker runs, agent PRs, fix rounds, outside commits on agent PRs (commits that the App did not author), reverts, and intake results. It sorts merged agent PRs into dark, lit, and risky tiers by their paths. `risk.core.ts` lists the risky files.
