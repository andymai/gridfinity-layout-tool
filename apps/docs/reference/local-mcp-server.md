---
title: Run the MCP server on your computer
description: 'Run the Layout Tool MCP server from a clone of the repository, so an AI coding assistant can plan drawers and write print files to your disk.'
questions:
  - 'Can I run the MCP server without the hosted service?'
  - 'Where do the STL files from a local server go?'
  - 'Which tools does the local server leave out?'
sources:
  - scripts/mcp-stdio.ts
  - api/_lib/mcp/server.ts
  - api/_lib/binFiles/index.ts
  - package.json
---

# Run the MCP server on your computer

Do you use an AI assistant that runs commands on your computer, such as Claude Code? You can run the Layout Tool's MCP server on the same computer. The assistant then starts the server itself and talks to it over stdio, with no network in between.

The local server runs the same code as the [public server](./ai-assistants). Use it when:

- You want the print files on your disk. A tool that makes an STL, 3MF or STEP file writes it to a folder and gives its path.
- You plan a lot of drawers and don't want to reach the [limits](./ai-assistants#limits) of the public server.
- You work offline.

## What it serves

| Tool              | Local server |
| ----------------- | ------------ |
| `drawer_fit`      | Yes          |
| `plan_layout`     | Yes          |
| `plan_drawers`    | Yes          |
| `check_layout`    | Yes          |
| `split_plan`      | Yes          |
| `baseplate_setup` | Yes          |
| `bin_size_for`    | Yes          |
| `print_estimate`  | Yes          |
| `design_bin`      | Yes          |
| `design_bins`     | Yes          |
| `docs_search`     | Yes          |
| `docs_read`       | Yes          |

It also gives the three starter prompts, the docs index, the JSON Schemas of the layout and bin design files, and the Agent Skill.

The local server has no account tools and no photo scan. Those need the hosted service. To use your saved layouts, [connect your account](./ai-assistants#connect-your-account) at the account address. An assistant can use both servers at once.

## Set it up

You need Node.js 26 and pnpm 11, as [Running locally](https://github.com/andymai/gridfinity-layout-tool/blob/main/CONTRIBUTING.md#running-locally) explains.

1. Clone the repository and install it:

   ```bash
   git clone https://github.com/andymai/gridfinity-layout-tool.git
   cd gridfinity-layout-tool
   pnpm install
   ```

2. Build the parts that the server reads, such as the docs and the print file code. This takes a minute or two:

   ```bash
   pnpm run mcp:setup
   ```

3. Add the server to your assistant. In Claude Code, run this command from the folder of the clone:

   ```bash
   claude mcp add --scope user gridfinity -- "$PWD/node_modules/.bin/tsx" "$PWD/scripts/mcp-stdio.ts"
   ```

   Restart Claude Code, or run `/mcp`, to see the tools.

For another assistant, add a stdio server with this command and these arguments. Use the full path to your clone:

```json
{
  "command": "/path/to/gridfinity-layout-tool/node_modules/.bin/tsx",
  "args": ["/path/to/gridfinity-layout-tool/scripts/mcp-stdio.ts"]
}
```

To try the server by hand, run `pnpm run mcp:stdio`. It waits for MCP messages on stdin.

## Print files

Ask the assistant for a file to print, and `design_bin`, `design_bins`, `baseplate_setup` or `check_layout` makes the file on your computer. The result gives the path of the file. The server uses the default print settings and makes each bin in one piece, as the public server does.

The files go to `Downloads/gridfinity` in your home folder. To use another folder, set `GRIDFINITY_MCP_OUT` when you add the server:

```bash
claude mcp add --scope user -e GRIDFINITY_MCP_OUT="$HOME/prints" gridfinity -- "$PWD/node_modules/.bin/tsx" "$PWD/scripts/mcp-stdio.ts"
```

A new file never replaces a different file with the same name. It gets a number, such as `(2)`. A large baseplate or layout can take some minutes.

## Links

A plan or a design still comes with a link, and the link opens the hosted app at gridfinitylayouttool.com. If you run a [self-hosted copy](./self-hosting), set `GRIDFINITY_MCP_ORIGIN` to its address, such as `http://nas.local:8080`, and the links open your copy.

## Keep it up to date

The server runs the code of your clone. After you pull new changes, run `pnpm install` and `pnpm run mcp:setup` again, then restart the assistant.

## What a tool call sends

Nothing goes to the Layout Tool's server. The tools run on your computer, and the server counts no calls. Your chat still goes to the company that runs your assistant, under its own terms. When you open a link, your browser opens the app as for any other link.
