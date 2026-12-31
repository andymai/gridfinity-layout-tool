---
title: Use the Layout Tool from an AI assistant
description: 'Connect Claude or another AI assistant to the Layout Tool, so it can fit your drawer, plan the bins, split a baseplate and estimate filament.'
questions:
  - 'How do I connect the Layout Tool to Claude?'
  - 'Can an AI assistant see or change my saved layouts?'
  - 'What does the Agent Skill add to the connector?'
sources:
  - api/mcp.ts
  - api/mcp/account.ts
  - api/_lib/mcp/scopeGate.ts
  - api/_lib/mcp/versionStore.ts
  - api/_lib/mcp/server.ts
  - api/_lib/mcp/telemetry.ts
  - api/_lib/mcp/analytics.ts
  - skills/gridfinity-layout-tool/SKILL.md
  - src/agent/tools/
  - src/features/cloud-share/components/SharedLayoutBanner/SharedLayoutBanner.tsx
  - src/features/connect/
---

# Use the Layout Tool from an AI assistant

Want to plan a drawer in a chat with Claude or another AI assistant? The Layout Tool has a public MCP server. MCP (Model Context Protocol) is the standard way for an AI assistant to use outside tools. Connect the server once, and the assistant can use the Layout Tool's own calculators.

## What the assistant can do

| Tool                 | What it does                                                                           |
| -------------------- | -------------------------------------------------------------------------------------- |
| `drawer_fit`         | Fits the grid to a drawer that you measured, with the spare room and the tallest bins  |
| `plan_layout`        | Places bins in a drawer, and gives a picture of the plan and a link that opens it      |
| `plan_drawers`       | Shares bins between the drawers of a cabinet or trolley, and plans each drawer         |
| `check_layout`       | Checks a whole layout file, and gives a picture of it and a link that opens it         |
| `split_plan`         | Splits a baseplate into pieces that fit your print bed                                 |
| `baseplate_setup`    | Sets up a baseplate for your drawer or grid and your print bed, and gives a link to it |
| `bin_size_for`       | Gives the bin size that makers most often use for a label, such as "M3 screws"         |
| `print_estimate`     | Estimates filament, print time and cost for standard bins                              |
| `design_bin`         | Designs a custom bin or a tool tray, and gives a drawing of it and a link to it        |
| `design_bins`        | Designs up to 8 custom bins in one call, each with a drawing and a link                |
| `start_photo_scan`   | Opens a photo scan, and gives a link and a QR code to the scan page                    |
| `read_photo_scan`    | Reads the outlines that the scan page sent, with the size of each tool                 |
| `add_photo_outlines` | Adds outlines that the assistant drew from a photo that you gave it                    |
| `docs_search`        | Searches these docs for a question about the app                                       |
| `docs_read`          | Reads one page of these docs                                                           |
| `send_feedback`      | Reports a missing tool, a problem or something that worked well to the developers      |

The assistant chooses the bin sizes in a plan, so treat them as a starting point. The other numbers come from the same code that the app runs.

Each tool gives a result as text and as structured data with a schema. A program that calls the server can read the numbers with no need to parse the text. When a tool refuses a request, it gives the reason as text only.

In an assistant that supports MCP Apps, `plan_layout` shows the drawer map of a plan with a bin in the chat, and `design_bin` shows the drawing of the bin. Each has a button that opens the result in the app.

The server also gives three starter prompts: **Plan a drawer**, **Split a baseplate** and **Design a bin**. It gives the docs index and the JSON Schemas of the layout and bin design files as resources. Where a client shows prompts and resources, you find them in its menu.

Where it fits, a plan keeps each category together in its own block of straight rows. Tell the assistant what you use every day, and the plan tries to put those bins nearer the front of the drawer.

A plan can also turn off the stacking lip of a bin on its top layer, for example for long utensils that lie across the rim. When you save the plan, the app makes a bin design with no lip for each size of these bins and links the bins to it.

These tools can't see or change your saved layouts. To let an assistant use them, [connect it to your account](#connect-your-account).

A plan opens in the layout editor with a banner at the top. Click <Ui k="share.banner.saveToMyLayouts" /> to keep it, as with a [shared layout](../sharing/share-links). A design link opens the bin designer and saves the design as a new one in your list. It doesn't change a design that you have. When you ask the assistant for a file to print, it can give a link that also opens the export dialog with STL, 3MF or STEP chosen. You then click the download button.

## Connect the server

The server address is:

```text
https://gridfinitylayouttool.com/api/mcp
```

It needs no account and no sign-in. To let the assistant use your saved layouts and bin designs, use the [account address](#connect-your-account) instead.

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

## Connect your account

Connect the assistant to your account, and it can also use your saved layouts and bin designs. It can see them, save new ones and send you changes to review. It sees only what syncs to your account, so first [sign in](../sharing/accounts-and-sync#sign-in) to the Layout Tool.

The account address is:

```text
https://gridfinitylayouttool.com/api/mcp/account
```

1. Connect the assistant to this address, as in [Connect the server](#connect-the-server). Don't choose **No sign in**. In Claude Code, add the address with `claude mcp add`, then run `/mcp` and choose the server.
2. The assistant opens the <Ui k="connect.title" /> page of the app. Sign in if the page asks.
3. Read what the assistant can do, then click <Ui k="connect.allow" />.

The assistant must support sign-in to an MCP server. The account address also has all the tools of the public address.

| On the page                    | The tools that it gives                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| <Ui k="connect.scope.read" />  | `list_my_layouts`, `list_my_folders`, `read_my_layout`, `read_my_baseplate`, `list_my_designs`, `read_my_design` |
| <Ui k="connect.scope.write" /> | `save_layout`, `save_design`, `save_cutouts`, `propose_changes`, `propose_design_changes`, `list_proposals`      |
| <Ui k="connect.scope.edit" />  | `apply_changes`, `rename_item`, `tag_design`, `move_layout`, `delete_layout`, `list_versions`, `restore_version` |

The page gives the last row as an option. Without it, the assistant sends each change to a saved item for you to review. A save always makes a new layout or a new design.

### Review a proposal

A proposal changes nothing until you apply it. Open Settings > <Ui k="settings.tabs.account" />. Under <Ui k="connect.proposals.heading" />, click <Ui k="connect.proposals.review" /> to see the changes on the layout or the bin, and apply them there. Click <Ui k="connect.proposals.decline" /> to drop a proposal. One Undo reverts an applied layout proposal. The account keeps a proposal for 30 days.

### Restore a copy

Before an assistant changes or deletes a layout or a bin design, the server keeps a copy for up to 30 days. An account keeps 50 copies and 4 MB of copies at most. Past that, the oldest copies go first, and the copies of deleted items go last. Under <Ui k="connect.changes.heading" />, restore a copy to put the item back as it was.

A restored layout loses each change after the copy, also a change that you made in the app. A restored bin design gets back its name and its tags. If its settings changed after the copy, the restore can't put it back.

### End the access

Under <Ui k="connect.assistants.heading" />, click <Ui k="connect.assistants.end" /> next to the assistant. To give an assistant different access, end its access, then connect it again.

## Scan your tools from a photo

The assistant can make pockets in the shape of your tools. It opens a photo scan with `start_photo_scan` and gives you a link and a QR code. The link opens the scan page of the app on your phone. Lay the tools apart on a sheet of paper, the calibration sheet or a baseplate, or put a bank card beside them. Then take a photo from straight above. The page traces the tools as [Trace a photo](../cutouts/photo-trace) explains. Remove a wrong outline before the page sends them. You can send up to 8 photos in 30 minutes.

The assistant then reads the size of each outline, and `design_bin` cuts a pocket in the shape of a tool. A photo shows no thickness, so the assistant asks you how thick each tool is.

You can also give the assistant a photo that you have. It looks at the photo, draws the outline of each tool by eye, and sends only those outlines with `add_photo_outlines`. We never get the photo. For sizes in millimetres, the photo needs a known length, such as a tape measure that lies flat beside the tools. The assistant then shows you a picture of the outlines, each with a name such as t1. Tell it which outlines are right, and it cuts pockets only from those. An outline by eye is less exact than the scan page, so ask for some clearance.

At the [account address](#connect-your-account), the assistant can also save the pockets of a design to your [cutout library](../cutouts/library) when you ask it to.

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

The assistant sends the tool's input to the Layout Tool's server: drawer sizes, bin sizes, labels, print bed sizes, the name and settings of a bin design, the link of a design to change, the words of a docs search and the link of a docs page. The server answers and keeps nothing. For each request, it counts the tool name, whether the tool worked, the time and the name of the assistant's software. It counts the AI model when the assistant names it, and the names of the inputs, but not their values. `send_feedback` is different: the text of the report goes to our analytics service (PostHog). [Your data and privacy](../introduction/your-data#ai-assistants) has the details.

At the [account address](#connect-your-account), the tools also read and write the layouts and bin designs in your account. There the server keeps the proposals and the copies.

Your chat itself goes to the company that runs your assistant, under its own terms.

## Limits

- Each network address can make a set number of calls each hour, and the server has a limit for each day. When the assistant reaches one, it gets a message to try again later.
- One design call can do a set amount of work on pockets. Above it, the answer says which part to make smaller, or says that it has no pocket checks or no drawing.
- A [self-hosted copy](./self-hosting) has no MCP server. Connect to the address above.
- An assistant that runs commands on your computer can [run the server there](./local-mcp-server). The local server has no limit on the number of calls, and it writes print files to your disk.
