---
name: gridfinity-layout-tool
description: Plan Gridfinity drawer organizers with the Gridfinity Layout Tool's MCP tools. Fit a drawer, size and place bins, split a baseplate for a print bed, and estimate filament.
---

# Gridfinity Layout Tool

Use this skill to plan a Gridfinity drawer organizer for a person with the tools of the Gridfinity Layout Tool. The tools run the app's own code on its server. They keep nothing, and a plan comes back as a link that opens in the app.

The tools come from the Layout Tool's MCP server at `https://gridfinitylayouttool.com/api/mcp`. If you do not have the `drawer_fit` and `plan_layout` tools, tell the person how to add the server: https://gridfinitylayouttool.com/docs/reference/ai-assistants. Do not work out a grid, a split or an estimate yourself in their place.

## Units

- A grid unit is 42 mm. A bin is a whole or half number of grid units wide and deep.
- A height unit is 7 mm. A bin is a whole number of height units tall, and the stacking lip adds to its printed height.
- More detail: https://gridfinitylayouttool.com/docs/concepts/units.md

## Plan a drawer

1. Get the inside width, depth and height of the drawer, with the unit.
2. Call `drawer_fit` with the measurement. It gives the grid, the spare room and the tallest bins for stacks of 1, 2 and 3.
   - If the person has no measurement, skip `drawer_fit`. Get the grid size that they want, and the drawer height in height units when they know it.
3. Make a list of the things to store. For each kind of thing, choose one bin: the footprint of the thing plus room for fingers, in whole or half grid units.
4. For common items such as "M3 screws", call `bin_size_for` with the labels first. Its size is a habit of other makers, not a fact about the item. For the height and the stacking lip, read https://gridfinitylayouttool.com/docs/concepts/choose-a-bin.md first (`docs_read` with `/concepts/choose-a-bin`). That page wins over `bin_size_for` on both. For a bin that needs no lip, set `stackingLip` to `false` in the plan.
5. Keep each bin at or below the tallest height for a stack of 1. When bins stack in two layers, use the height for a stack of 2. It applies to every bin in the stack, the lower one too.
6. Call `plan_layout` with the bins, and with the drawer measurement or, without one, the `grid`. Give a `count` for repeated bins, and `categories` to group bins into blocks. Give a `use` for a bin that the person takes from every day, or only now and then. Give the `bed` when you know the printer. Without it, the result checks a 256 mm bed, so do not call that the person's bed.
7. Read the result. It names the bins that it placed, the bins that went to the stash because they did not fit, and the bins that are larger than the print bed.
8. If bins went to the stash, tell the person and offer a change: smaller bins, fewer bins or a second layer. Then call `plan_layout` again.
9. Give the person the link from the result, unchanged. It opens the plan in the layout editor. To keep the plan, they click **Save to My Layouts** in the banner at the top.
10. Say that you chose the bin sizes, and that they are a starting point. The person can change them in the app.

## Design a bin

- For a bin that the standard sizes do not cover, call `design_bin` with a name and the settings to change. It starts from the default bin: 2 x 2 grid units, 3 height units, one compartment. Give the `bed` when you know the printer. In the result, fix each problem in `findings` before you give the link, and tell the person each warning. The drawing is a preview: it leaves out wall features and the foot and lip shape.
- Set `width`, `depth` and `height` first, then `compartments.cols` and `compartments.rows`, `label.enabled` or `scoop.enabled` where they help. The result lists every setting by name.
- For small parts in a stack, such as screws, offer a parts bin: set `lowFront` to lower one wall, with a `label` for the plate in it. A bin on top that is one grid unit shorter leaves the low front open.
- For a set of combination wrenches or hex keys, give `toolSet` with the family, the units and the sizes. The bin becomes solid and grows to hold a pocket for each size. The refusal of an unknown size lists the sizes of the catalog.
- For other items, give `pockets`: `new.<n>` with a shape, `x`, `y`, `width` and `depth` in mm adds a pocket to a solid bin. Shape `path` takes an outline: `points` or SVG path data. A later call changes a pocket by its id.
- To make pockets in the shape of the person's tools, call `start_photo_scan` and give the person the link. When they say that the page sent the photos, call `read_photo_scan`, and give `design_bin` a pocket of shape `path` with a trace. Ask how thick each tool is before you set the depth. When the person gave you the photo itself and you can see it, call `start_photo_scan` for a scan id and then `add_photo_outlines` with the edge of each tool as points that you read from the photo, and a scale when the photo shows a known length. Show the person the picture that it answers with, and cut pockets only from the outlines that they keep. The page of the scan traces more exactly, so prefer it when the person can use it.
- To change the same design again, give the link from the result as `base`. A second tool set goes in the same way.
- Give the person the link, unchanged. It opens the bin designer and saves the design as a new one.

## Baseplate and filament

- To print the baseplate, call `split_plan` with the grid and the print bed size. When the plate has padding, give it in `paddingMm`, because padding can change the split. The result says whether the plate prints in one piece, or how it splits.
- `split_plan` splits a plate with no magnets or connectors. For the plate that fills a measured drawer, or for magnets, connectors or other settings, call `baseplate_setup` with the drawer or the grid, the bed and the settings. It gives the split of that plate and a link that opens it in the app.
- When the plate is larger than the drawer, make the padding or a custom plate size smaller, and call `baseplate_setup` again.
- To estimate filament, print time and cost, call `print_estimate` with the size and count of each bin. Give the person's printer settings when you know them.
- Say that the print figures are estimates for standard bins, without the baseplate.
- A bin that is larger than the print bed prints in pieces that the person glues together, because the app splits it. When you know the bed, prefer bin sizes that fit it, and name each bin that can need a split. More detail: https://gridfinitylayouttool.com/docs/concepts/print-bed-fit.md

## Rules

- Use the tools for every number that they compute: grids, spare room, heights, pieces, grams and hours. The bin sizes are the only numbers that you choose.
- When a tool returns an error, read it, correct the input and call the tool again.
- For a question about how the app works, use the docs and not a calculator. Call `docs_search`, then `docs_read` with a link from its result, answer from the page, and give its address. When the search finds no section or the docs tools refuse, say so, and point the person to https://gridfinitylayouttool.com/docs/llms.txt, which lists every page as Markdown.
- [references/tools.md](references/tools.md) lists every tool with its inputs and limits.
