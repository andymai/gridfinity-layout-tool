# Factory intake

`factory-intake.yml` triages an issue from a person outside the project, or a PostHog error report. The dispatcher starts it 10 minutes after the issue opens, one run at a time, and at most `FACTORY_INTAKE_DAILY_CAP` (default 10) in a UTC day. The rules are in `intake.core.ts`.

- Intake skips bots other than PostHog with an error link, issues with an assignee or with a factory or hold label (`needs-design`, `feature`), and reports that a maintainer already answers.
- The agent (Sonnet) reads the report and a map of the skills. It has no tools, repository settings, or MCP servers, because the App posts its answer in public. The post step refuses a session that had a tool. It renders the answer with GitHub's Markdown API and rejects a mention, an image, or a link outside the repository. A rejected answer goes to the run log, and the report gets another triage, at most 3 in all.
- A spec becomes a task issue by the App. A spec from a person's report gets `factory:proposed`, and a maintainer's 👍 queues it. A spec from an error report gets `factory:queued`. Its PR closes the task and the report.
- Otherwise, the reporter gets one question (`factory:asked`, triaged again after a reply), or a maintainer gets a decision request (`factory:triaged`).
- An error report has no reporter to ask. Its triage writes a spec, asks a maintainer, or closes it as noise (`factory:noise`, not planned). A report with no app frame, no named fault, and no spike is noise. The dispatcher closes a later open issue with the same fingerprint, or the same title and code lines, as a duplicate, with no run.
