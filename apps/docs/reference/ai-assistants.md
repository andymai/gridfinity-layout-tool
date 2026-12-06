---
title: Use the Layout Tool from an AI assistant
description: 'Connect Claude or another AI assistant to the Layout Tool, so it can fit your drawer, plan the bins, split a baseplate and estimate filament.'
questions:
  - 'How do I connect the Layout Tool to Claude?'
  - 'Can an AI assistant see or change my saved layouts?'
  - 'What does the Agent Skill add to the connector?'
sources:
  - api/mcp.ts
  - api/lib/mcp/server.ts
  - api/lib/mcp/telemetry.ts
  - skills/gridfinity-layout-tool/SKILL.md
  - src/agent/tools/
  - src/features/cloud-share/components/SharedLayoutBanner/SharedLayoutBanner.tsx
---

# Use the Layout Tool from an AI assistant

Want to plan a drawer in a chat with Claude or another AI assistant? The Layout Tool has a public MCP server. MCP (Model Context Protocol) is the standard way for an AI assistant to use outside tools. Connect the server once, and the assistant can use the Layout Tool's own calculators.

## What the assistant can do

| Tool              | What it does                                                                           |
| ----------------- | -------------------------------------------------------------------------------------- |
| `drawer_fit`      | Fits the grid to a drawer that you measured, with the spare room and the tallest bins  |
| `plan_layout`     | Places bins in a drawer, and gives a picture of the plan and a link that opens it      |
| `plan_drawers`    | Shares bins between the drawers of a cabinet or trolley, and plans each drawer         |
| `check_layout`    | Checks a whole layout file, and gives a picture of it and a link that opens it         |
| `split_plan`      | Splits a baseplate into pieces that fit your print bed                                 |
| `baseplate_setup` | Sets up a baseplate for your drawer or grid and your print bed, and gives a link to it |
| `bin_size_for`    | Gives the bin size that makers most often use for a label, such as "M3 screws"         |
| `print_estimate`  | Estimates filament, print time and cost for standard bins                              |
| `design_bin`      | Designs a custom bin or a tool tray, and gives a drawing of it and a link to it        |
| `design_bins`     | Designs up to 8 custom bins in one call, each with a drawing and a link                |
| `docs_search`     | Searches these docs for a question about the app                                       |
| `docs_read`       | Reads one page of these docs                                                           |

The assistant chooses the bin sizes in a plan, so treat them as a starting point. The other numbers come from the same code that the app runs.

Each tool gives a result as text and as structured data with a schema. A program that calls the server can read the numbers with no need to parse the text. When a tool refuses a request, it gives the reason as text only.

In an assistant that supports MCP Apps, `plan_layout` shows the drawer map of a plan with a bin in the chat, and `design_bin` shows the drawing of the bin. Each has a button that opens the result in the app.

The server also gives three starter prompts: **Plan a drawer**, **Split a baseplate** and **Design a bin**. It gives the docs index and the JSON Schemas of the layout and bin design files as resources. Where a client shows prompts and resources, you find them in its menu.

Where it fits, a plan keeps each category together in its own block of straight rows. Tell the assistant what you use every day, and the plan tries to put those bins nearer the front of the drawer.

The tools can't see or change your saved layouts. A plan opens in the layout editor with a banner at the top. Click <Ui k="share.banner.saveToMyLayouts" /> to keep it, as with a [shared layout](../sharing/share-links). A design link opens the bin designer and saves the design as a new one in your list. It doesn't change a design that you have. When you ask the assistant for a file to print, it can give a link that also opens the export dialog with STL, 3MF or STEP chosen. You then click the download button.

## Connect the server

The server address is:

```text
https://gridfinitylayouttool.com/api/mcp
```

It needs no account and no sign-in.

### Claude apps

On a Free, Pro or Max plan:

1. In Claude, open **Customize**, then **Connectors**.
2. Click **+ Add**, then **Add custom connector**.
3. Type a name, such as "Gridfinity Layout Tool", and paste the server address.
4. Click **Continue**. For sign-in, choose **No sign in**.

A Free plan can have one custom connector. On a Team or Enterprise plan, an owner adds the connector in **Organization settings**, then **Connectors**. Members then click **Connect** next to it.

### Claude Code

The plugin adds the server and the Agent Skill in one step. Run these two commands in Claude Code:

```text
/plugin marketplace add andymai/gridfinity-layout-tool-plugin
/plugin install gridfinity-layout-tool@gridfinity-layout-tool
```

The plugin is [on GitHub](https://github.com/andymai/gridfinity-layout-tool-plugin).

To add only the server, run this command in a terminal instead:

```bash
claude mcp add --transport http gridfinity https://gridfinitylayouttool.com/api/mcp
```

The connector then works in the current project. To use it in every project, run this command instead:

```bash
claude mcp add --transport http --scope user gridfinity https://gridfinitylayouttool.com/api/mcp
```

### Other assistants

Any assistant that can add a remote MCP server over HTTP can use the same address. Look in its help for "custom connector" or "MCP server".

## Add the Agent Skill

The connector gives the assistant the tools. The Agent Skill teaches it the steps: measure the drawer, size the bins, plan, then split the baseplate. It also tells the assistant where these docs are.

The server also gives the Skill to a client that reads skills from an MCP server. For other clients, add it by hand.

[Download the Agent Skill](/gridfinity-layout-tool-skill.zip) as a ZIP file.

- **Claude apps:** open **Customize**, then **Skills**. Click **+**, then **Create skill**, then **Upload a skill**, and choose the ZIP file. Code execution must be on.
- **Claude Code:** the [plugin](#claude-code) has the Skill. Without the plugin, unzip the file into your skills folder:

  ```bash
  unzip gridfinity-layout-tool-skill.zip -d ~/.claude/skills/
  ```

The Skill is also [on GitHub](https://github.com/andymai/gridfinity-layout-tool/tree/main/skills/gridfinity-layout-tool), for assistants that read a skill folder.

## What a tool call sends

The assistant sends the tool's input to the Layout Tool's server: drawer sizes, bin sizes, labels, print bed sizes, the name and settings of a bin design, the link of a design to change, the words of a docs search and the link of a docs page. The server answers and keeps nothing. For each tool call, it counts the tool name, the result, the time and the name of the assistant's software. It doesn't count your input. [Your data and privacy](../introduction/your-data#ai-assistants) has the details.

Your chat itself goes to the company that runs your assistant, under its own terms.

## Limits

- Each network address can make a set number of calls each hour, and the server has a limit for each day. When the assistant reaches one, it gets a message to try again later.
- A [self-hosted copy](./self-hosting) has no MCP server. Connect to the address above.
