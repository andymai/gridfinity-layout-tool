---
name: projections
description: Projections (githubnext/projections) maps systems in this repository and shows how a change reshapes them. Definitions are in .projections/. Load it to run, change or add a projection, or when the `projections` CLI or one of its extractors fails here.
---

# Projections

The `projections` CLI holds the full guide. Run `projections help authoring` before you write or change an extractor, and `projections help agents create-projection` to add one. To install the CLI, follow https://github.com/githubnext/projections/blob/main/docs/agents/install.md. The factory worker has it installed.

Definitions are in `.projections/`, because the factory worker does not publish changes under `.github/`, and the CLI reads either folder. A custom extractor is `.projections/<id>/extract.mjs`, and its definition `.projections/<id>.json` names that file in `extractor.sources` and `extractor.command`.

## The projections

| ID                                   | Extractor | What it shows                                                                                                                      |
| ------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `cqrs-commands`                      | custom    | Each command, the event it emits, and the subscribers of that event, grouped by domain. Badges show v1 or v2, undo and validation. |
| `api-env`                            | custom    | Each `/api` route, its methods, and the kill switches, limits, staff lists and credentials it reads, also through imports.         |
| `github-actions-jobs-ci`             | built-in  | The job graph of `ci.yml`.                                                                                                         |
| `github-actions-jobs-factory-worker` | built-in  | The job graph of `factory-worker.yml`.                                                                                             |
| `workspace-dependencies`             | built-in  | Workspace packages and their dependencies.                                                                                         |

Compare a change with `projections compare <before>..<after> -p <id> --trust`. The custom extractors are repository code, so they need `--trust`. `projections bookmark run` compares the saved pairs in `.projections-bookmarks.json`. `.github/workflows/projections.yml` uploads the extractions of each pull request and main commit, and `projections compare --ci` reads them.

## Add a projection

1. Read `projections help authoring`, then write the definition and the extractor.
2. Run `projections check -p <id> --trust`. All checks must pass. The renderer checks skip when no browser is installed.
3. Run `projections compare <sha>^..<sha> -p <id> --trust` for each merge that the task names, and make sure that the output shows the change.
4. Add each of those merges to `.projections-bookmarks.json`, with `before` as the parent and `after` as the merge, and add a row to the table above.

## Traps

- The custom extractors match source text in the registries, not the type checker. If a change alters the shape of a registry that `cqrs-commands/extract.mjs` or `api-env/extract.mjs` reads, update the extractor in the same PR. Then run `projections check -p <id> --trust`.
- `api-env` takes a file under `api/` as a route only when it has a default export and no `_` path segment. It leaves out the `VERCEL_*` variables and the names in `inputs.shared`, because nearly every route reads them through the shared helpers.
- `cqrs-commands` uses `relevance` hints, not `execution.scope`. A sweep samples by scope first, and a scope of `src` samples changes that never touch CQRS, so the projection reads as quiet.
- Keep only facts about an item in its `data`. A count or a list of other items marks the item modified on changes that did not touch it.
