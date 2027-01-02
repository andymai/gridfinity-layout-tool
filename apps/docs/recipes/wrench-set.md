---
title: A wrench set in one bin
description: 'Pick the wrench sizes you have, and get a solid bin with a pocket for each wrench, its size beside it and a finger channel.'
questions:
  - 'My wrenches are an old no-name set. Tool set or a phone scan?'
  - 'Can my wrench bin go into my drawer layout as a linked bin?'
  - 'Can the same window make a holder for my batteries and drill bits?'
sources:
  - src/shared/toolSets/generateToolSet.ts
  - src/shared/toolSets/nestLayout.ts
  - src/shared/toolSets/wrenchOutline.ts
  - src/shared/toolSets/hexKeyLayout.ts
  - src/shared/toolSets/hexKeyOutline.ts
  - src/shared/toolSets/uprightLayout.ts
  - src/shared/toolSets/catalog.ts
  - src/features/bin-designer/components/panel/CutoutsSection/toolSets/ToolSetDialog.tsx
  - src/features/bin-designer/components/panel/CutoutsSection/toolSets/CellCounts.tsx
  - src/features/bin-designer/components/panel/CutoutsSection/toolSets/useToolSets.ts
  - src/features/bin-designer/components/panel/CutoutsSection/toolSets/planToolSetPlacement.ts
  - src/features/bin-designer/components/CutoutWorkspace/ToolSetEditButton.tsx
---

# A wrench set in one bin

A shadow board for wrenches shows at a glance which size is out of the drawer. In this recipe, you pick the sizes of your combination wrenches, and the bin designer cuts a pocket for each one. The pockets nest head to tail, the size of each wrench sits engraved beside its box end, and one finger channel runs across the handles.

::: warning Experimental
Tool sets are new. The pockets use the published sizes of several brands, not your own wrenches, so print a fit test before the full bin.
:::

## What you need

- Your combination wrenches, metric or SAE. A wrench lies flat in its pocket, so the bin is as long as your longest wrench plus a few millimeters.
- A print bed large enough for that length, or a printer that prints the bin in pieces.

## Step 1: Start a solid bin

1. Open the [bin designer](https://gridfinitylayouttool.com/designer).
2. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />.
3. Click <Ui k="binDesigner.editCutouts" />.

You don't need to set the bin size. The set makes the bin grow to fit it.

On a computer, there is a shortcut: in the <Ui k="binDesigner.group.interior" /> group, click <Ui k="binDesigner.toolSets.addTitle" />. The bin becomes solid, and the window in Step 2 opens. If you close the window without a set, the bin goes back to its earlier interior.

## Step 2: Pick your sizes

1. In the toolbar on the left of the board, click <Ui k="binDesigner.toolSets.addTitle" /> (the wrench).
2. Pick <Ui k="binDesigner.toolSets.unitsMetric" /> or <Ui k="binDesigner.toolSets.unitsSae" />.
3. Click a set under <Ui k="binDesigner.toolSets.presets" />, or click single sizes to add or remove them.
4. Click <Ui k="binDesigner.toolSets.add" />.

Two switches in the window are on by default. <Ui k="binDesigner.toolSets.engraveSizes" /> engraves each size beside its pocket, in 5 mm text. If there is no room beside a pocket, the size goes on the pocket. <Ui k="binDesigner.toolSets.fingerChannel" /> cuts one channel across the handles for your fingertips. The channel stops 1 mm above the floor of the shallowest pocket, so the gap is larger above a deeper pocket.

The preview in the window shows the pockets, the sizes and the channel before you add them. The set lands in the bin as one group. When there is free room for it, also beside or behind other pockets, the bin keeps its size. If there is none, the bin grows by as few grid cells as it can. If the deepest pocket needs a taller bin, the bin grows taller too. When the bin has to grow, the window gives its new size before you add the set.

Each pocket has two depths. The box end is thicker than the handle, so its well is deeper. The wrench lies level, with its top flush with the bin's top.

## Step 3: Check the fit

Wrench brands differ. At 13 mm, one brand's wrench is more than 30 mm longer than another's. So that every brand fits, the open end's well is longer than one head. It runs from the shortest published length to the longest. The pockets hold the widest published heads too.

1. Click the set to select it, and click <Ui k="binDesigner.cutouts.fitTest.button" />.
2. Print the test, and put your wrench in it.

If a wrench is too tight, open the set again and raise <Ui k="binDesigner.toolSets.clearance" />.

## Change the set later

Click any pocket of the set to select the whole set, then click <Ui k="binDesigner.toolSets.edit" />. Change the sizes or the options, and click <Ui k="binDesigner.toolSets.update" />. The bin designer builds the set again in the same place, or in another free place when it no longer fits there.

A shape that you add to the set's group yourself stays through an update. If you locked a pocket of the set, unlock it before you update the set.

::: tip
An update replaces the changes you made by hand to the set's pockets. To keep a hand-made change, update the set first, then make the change.
:::

You can add a second set to the same bin, for example metric and SAE wrenches side by side. Each set has its own <Ui k="binDesigner.toolSets.edit" />.

## A hex key set

The same window makes a holder for L-shaped hex keys (Allen keys).

1. In the window, click <Ui k="binDesigner.toolSets.family.hexKey" />.
2. Pick <Ui k="binDesigner.toolSets.unitsMetric" /> or <Ui k="binDesigner.toolSets.unitsSae" />, then pick your sizes.
3. Click <Ui k="binDesigner.toolSets.add" />.

The keys nest L inside L, with the largest key on the outside. The bin designer engraves each size past the tip of its long arm. The finger channel crosses the long arms. It stops 1 mm above the floor of the deepest pocket, so a fingertip gets under the thin keys.

The pockets use the largest sizes in ISO 2936 (metric) and ASME B18.3 (SAE) for standard short-arm keys. Long-arm keys do not fit these pockets.

## A battery or drill bit set

The same window also makes holders for batteries and drill bits. They stand upright, each in its own round hole, so there is no finger channel.

**Batteries**: click <Ui k="binDesigner.toolSets.family.roundCell" />, then type how many AAA, AA, C and D batteries you have. A set takes up to 100. Each size gets its own rows, with its name engraved at the left end. The holes are 25 mm deep, so the bin grows to 5u if it is lower.

**Drill bits**: click <Ui k="binDesigner.toolSets.family.drillBit" /> and pick <Ui k="binDesigner.toolSets.unitsMetric" /> or <Ui k="binDesigner.toolSets.unitsSae" />. The metric sizes go from 1 to 13 mm in steps of 0.5 mm. The inch sizes go from 1/16 to 1/2 in steps of 1/64. Each hole has its size engraved in front of it. The holes are 20 mm deep, so the bin grows to 4u if it is lower.

At least 1.2 mm of plastic stays around each hole, and at least 1 mm under it. The holes can stand in more or fewer rows, so the set takes a layout that fits the free room of your bin. The bin grows only when no layout fits.

## A socket set

The same window also makes a holder for the sockets of a ratchet. Each socket stands in its own round hole, with its size engraved in front of it.

### Add the sockets

1. In the <Ui k="binDesigner.group.top" /> group of the bin designer, turn off <Ui k="assembledHeight.stackingLip" />. The sockets stand above the rim, so no bin can go on top.
2. Start a solid bin as in [Step 1](#step-1-start-a-solid-bin), and open the window as in [Step 2](#step-2-pick-your-sizes). Then click <Ui k="binDesigner.toolSets.family.driveSocket" />.
3. Pick the <Ui k="binDesigner.toolSets.drive" />: the size of the square hole that goes on the ratchet. Another drive starts again with the first ready-made set of that drive.
4. Pick the <Ui k="binDesigner.toolSets.length" /> of your sockets, then <Ui k="binDesigner.toolSets.unitsMetric" /> or <Ui k="binDesigner.toolSets.unitsSae" />.
5. Click a set under <Ui k="binDesigner.toolSets.presets" />, or click single sizes. Leave out the sizes of impact sockets and of very short sockets, because they need [their own holes](#sockets-that-need-their-own-holes). The top of the window gives the depth of the holes, so compare it with the length of your shortest socket.
6. Click <Ui k="binDesigner.toolSets.add" />.

A set has one hole for each size. If you have one size from two brands, add a second set for the extra sockets.

The holes are 12 to 18 mm deep for standard sockets and 20 to 30 mm for deep ones, and a larger drive has deeper holes. If the bin is too low for the holes, it grows taller.

### Measure the widest end

The holes use the widest published hand sockets, so that sockets of different brands fit, either way up. A slim socket can sit loose. Most inch widths come from one brand, so check those with care.

1. Measure the outside of each socket at its widest end. On a small socket, that is often the drive end.
2. Click the set, then double-click a hole. In <Ui k="binDesigner.cutouts.section.transform" />, the W and H fields show the width that the hole is made for. The clearance comes on top of it.
3. If a socket is much narrower than its hole, type your measured width in W and H. If it is wider, give it [its own hole](#sockets-that-need-their-own-holes).

Pick the sizes and the clearance of the set before you type widths, because <Ui k="binDesigner.toolSets.update" /> replaces the widths that you typed. If you take a size out of the set later, type them again.

### Print a fit test for the sockets

1. Click the set, and click <Ui k="binDesigner.cutouts.fitTest.button" />.
2. Print the test, and put the widest end of each socket in its hole. [Print a fit test](../cutouts/print-checks#print-a-fit-test) explains the two kinds of test.
3. If all the sockets are a little tight, click <Ui k="binDesigner.toolSets.edit" /> and raise <Ui k="binDesigner.toolSets.clearance" />. Then type your measured widths again.
4. If one socket is loose, type its measured width as above.

### Sockets that need their own holes

- **Impact sockets**: these are wider than hand sockets, and the set leaves their widths out. Measure each one, and draw a hole of that width.
- **Very short sockets**: a hole of the set can be so deep that there is nothing left to grip. Draw a hole about half as deep as the socket is long.

For both, leave the size out of the set. [Sockets and bits](../concepts/choose-a-bin#sockets-and-bits) shows how to draw the holes by hand.

## Fit upright tools

A hole for a thin bit can print too tight. Print a fit test, and raise <Ui k="binDesigner.toolSets.clearance" /> if you need more room.
