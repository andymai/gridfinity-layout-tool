---
title: Troubleshooting prints
description: 'Solve common print problems: lifted corners, failed feet, tight bins, missing labels, rejected 3MF files and wrong colors.'
questions:
  - 'I slice in Cura, and my bin feet stick in the plate. What do I change?'
  - "My 4 × 3 bin with a honeycomb wall pattern won't export. Why?"
  - "A 4 × 4 bin with 16 magnets won't lift out. Fewer magnets or none?"
sources:
  - src/features/bin-designer/hooks/useSyncPhysicalUnits.ts
  - src/shell/layoutExport/planLayoutBinExport.ts
  - src/features/design-linking/hooks/useQuickExport.ts
  - src/shell/layoutExport/buildLayoutManifest.ts
  - src/features/generation/README.md
  - src/features/bin-designer/components/ExportDialog/ExportDialog.tsx
  - src/features/baseplate/hooks/useBaseplateExport.ts
  - src/core/baseplateDefaults.ts
  - src/features/bin-designer/components/ParameterPanel/BinScrollPanel/BinScrollPanel.tsx
---

# Troubleshooting prints

Something went wrong with a print or an export? Find what you see below. Each problem starts with the fix, then tells you why it happens.

| Where            | What you see                                                                                                                                                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In the plate     | [A bin is too tight](#a-bin-is-too-tight-in-the-plate) or [flares at the bottom](#still-tight-with-the-same-grid), [sits high](#a-bin-sits-high-on-one-spot), or [is hard to lift out](#a-big-bin-with-magnets-is-hard-to-lift-out) |
| On the print bed | [A corner lifts from the bed](#a-corner-lifts-from-the-bed), or [the print fails where the feet end](#the-print-fails-where-the-feet-end)                                                                                           |
| Baseplate pieces | [Connector keys are too tight](#the-connector-keys-are-too-tight) or [too loose](#the-connector-keys-are-too-loose), or [stacked plates stick together](#stacked-plates-stick-together)                                             |
| Labels           | [Labels are blank or missing](#the-labels-are-blank-or-missing)                                                                                                                                                                     |
| The layout ZIP   | [Bins are missing](#bins-are-missing-from-the-layout-zip), or [the baseplate is missing](#the-baseplate-is-missing-from-the-layout-zip)                                                                                             |
| The slicer       | [Bambu Studio rejects the file](#bambu-studio-rejects-the-3mf-file), or [the colors are wrong](#the-colors-are-wrong)                                                                                                               |
| The export       | [The export stops with an error](#the-export-stops-with-an-error)                                                                                                                                                                   |

## A bin is too tight in the plate

**Fix:** export the bin again from the layout that the plate belongs to.

1. Open the layout of the drawer, then open the bin in the bin designer.
2. Export the bin again.
3. Did you change the <Ui k="baseplate.gridUnit" /> after you printed the plate? Then export and print the plate again too.

**Why:** the gap between a bin foot and a plate pocket comes from the Gridfinity standard, and no setting changes it. The cause that you can fix in the Layout Tool is a bin with a different grid from the plate. The bin designer takes the grid unit, the height unit, the magnet anchor and the low-profile base from the active layout.

### Still tight with the same grid?

**Fix:** look at the bottom edge of a foot. If it flares out, the first layer printed too wide. This is called elephant's foot. Turn on the setting for it in your slicer, then print the bin again:

| Slicer                   | Setting                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------- |
| PrusaSlicer              | Print Settings > Advanced > Elephant foot compensation, in Advanced or Expert mode |
| Bambu Studio, OrcaSlicer | Quality > Precision > Elephant foot compensation                                   |
| Cura                     | Initial Layer Horizontal Expansion, as a value below zero                          |

For a 0.4 mm nozzle, a value near 0.2 mm usually works, or −0.2 mm in Cura. If the bin is still tight, raise the value a little at a time. In Cura, make it a little more negative.

**Why:** the nozzle presses the first layer onto the hot bed, so that layer spreads out. The bottom of each foot is then wider than its pocket. A first layer that prints too close to the bed makes this worse, so check the first-layer height of your printer too.

## A corner lifts from the bed

**Fix:** go through these steps in order, and print again after each one.

1. Wash the bed with warm water and dish soap, and dry it. Don't touch it after that.
2. Add a brim of about 5 mm in your slicer. The table below says where. Check the width as well as the type, because a brim of 0 mm prints nothing.
3. Keep cold air away from the printer. Close its door, or move it away from an open window. For PLA in a closed printer, leave the lid open.
4. Print smaller pieces. For a baseplate, set a smaller <Ui k="baseplate.printBedSize" />, so that it splits into more pieces. See [Split for your print bed](../baseplates/splitting).

| Slicer                   | Setting                                                    |
| ------------------------ | ---------------------------------------------------------- |
| PrusaSlicer              | Print Settings > Skirt and brim > Brim type and Brim width |
| Bambu Studio, OrcaSlicer | Others > Brim type                                         |
| Cura                     | Build Plate Adhesion > Build Plate Adhesion Type           |

**Why:** plastic shrinks when it cools. The wider the part, the harder it pulls at its corners, so a large baseplate lifts sooner than a small bin.

## The print fails where the feet end

The first layers look good. Then, about 5 mm above the bed, a foot comes loose or the floor gets rough.

**Fix:**

1. Wash the bed, and make sure that the first layer sticks at every foot.
2. Print with 15% infill or more, so that the floor has something to rest on.
3. Set the part cooling fan to the normal value for your filament. The top of a foot leans out, and its edge curls up when it stays hot.
4. Turn on Z hop in your slicer, so that the nozzle lifts over the feet when it moves between them.
5. Print the bin with its feet on the bed and without supports.

**Why:** every foot starts as a small island of its own. Until the floor joins them, each foot holds on to the bed alone, and a nozzle that hits a curled edge can knock it over.

## A bin sits high on one spot

**Fix:** look for a screw head or a magnet that stands up from the plate. A screw head must sit flush. Set <Ui k="baseplate.screwHoles.headStyle.label" /> and <Ui k="baseplate.screwHoles.headDiameter.label" /> to match your screws, then export and print the plate again. See [Magnets and screws](../baseplates/magnets-and-screws).

## A big bin with magnets is hard to lift out

**Fix:** in the bin designer, open <Ui k="binDesigner.group.base" /> and turn on <Ui k="binDesigner.base.cornerHolesOnly" />.

**Why:** each magnet adds grip. With this option, the bin has magnets at its outer corners only, so it needs fewer magnets and lifts off the plate more easily.

## The connector keys are too tight

**Fix:**

1. Print the connector fit test, and set <Ui k="baseplate.connectorFit.label" /> to the best value.
2. In your slicer, set the elephant foot compensation to about 0.1 to 0.2 mm. In Cura, set Initial Layer Horizontal Expansion to about −0.1 to −0.2 mm. The [table of slicers](#still-tight-with-the-same-grid) shows where the setting is.
3. Use a 0.4 mm nozzle for the keys if you can.

The same steps help when the plate pieces are too tight. See [Fit and tolerances](./fit-and-tolerances#when-a-connector-key-is-too-tight).

## The connector keys are too loose

**Fix:** print the connector fit test, set <Ui k="baseplate.connectorFit.label" /> to the value on the piece that clicks, and print the plate pieces again.

**Why:** <Ui k="baseplate.connectorFit.label" /> changes only the slot in the plate pieces. The key keeps its size, so a new key does not fit more tightly. Below the value where the gap around the key is zero, the slot does not change. See [Fit and tolerances](./fit-and-tolerances#when-a-connector-key-is-loose) for that value for each connector.

## Stacked plates stick together

**Fix:** set the layer height in your slicer to the stack gap or less, or make <Ui k="baseplate.stackPrint.gap.label" /> larger. Print the stack fit test before the next full tower.

**Why:** a layer that is taller than the gap closes the gap during the print, and the plates fuse together. See [Eco plates and stack printing](../baseplates/eco-and-stack-printing).

## The labels are blank or missing

### The tabs print blank, but the layout shows text

**Fix:** export the layout with <Ui k="header.export" />, or export the bin with <Ui k="common.export" /> under <Ui k="designLinking.inspector.linkedDesign" /> in the inspector. Or type the label text in the design, in <Ui k="binDesigner.group.interior" />.

**Why:** if <Ui k="binDesigner.labelText" /> is blank, linked bins print the label that they have in the layout. Only the 3D layout preview, the layout ZIP and the inspector export fill in those labels. An export from the bin designer prints the tabs blank.

### The bin list warns about blank label tabs

**Fix:** add the text in the bin designer. If the row has a label, make the label shorter.

**Why:** the bin list shows <Ui k="print.row.blankLabelTabs" /> on a row whose tabs will print with no text. A bin label that is too long for its tab doesn't print.

<Screenshot id="printing-troubleshooting-blank-labels" alt="The bin list with a row of three 1 by 1 bins that have no label. Below the size, the row shows Label tabs are blank." spec="Layout editor with three unlabeled 1 by 1 bins, linked to a saved design that has label tabs and no label text, and three labeled bins. Crop to the bin list." />

### The label plates are not in the bin file

**Fix:** in the export dialog of the bin designer, use the second download button to get the plates. The layout ZIP puts them in the `labels/` folder.

**Why:** the plates are separate prints, so the bin file never holds them. The ZIP skips a plate that is wider than the print bed, and the manifest counts the skipped plates. If a label sheet fails, the ZIP holds no label sheets, and a message says so.

## Bins are missing from the layout ZIP

**Fix:** open `manifest.txt` in the ZIP. Its last section lists each bin that the export skipped, and why:

| Reason                                              | What to do                                                                                                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The bin has no link to a saved design.              | In the export dialog, click <Ui k="layoutExport.createDesigns" />. Or link the bin to a design of your own. See [Saved designs and linked bins](../concepts/saved-designs). |
| The linked design could not load.                   | Open the bin and link it to a design that exists.                                                                                                                           |
| STEP cannot hold an imported mesh or a mesh cutout. | Export the layout as STL or 3MF.                                                                                                                                            |
| The 3D engine crashed on the design.                | Make the design simpler, and export again. See [The export stops with an error](#the-export-stops-with-an-error).                                                           |

Do you see fewer files than bins? That's normal. Each design is in the ZIP once, not once for each bin. Print each file as many times as the manifest says.

## The baseplate is missing from the layout ZIP

**Fix:** read the message that the export shows. If it names some pieces, open the baseplate generator and click <Ui k="baseplate.splitResetAuto" />, or add a split. Then export again.

**Why:** if the baseplate fails, the Layout Tool exports the bins only, and a message tells you. The pieces that the message names are pieces of your custom split that are larger than the print bed. See [Split for your print bed](../baseplates/splitting#draw-your-own-split-lines).

## Bambu Studio rejects the 3MF file

**Fix:** update Bambu Studio to 2.8.3 or later. For a one-color part, you can also export STL.

**Why:** Bambu Studio versions 2.8.2.60 and 2.8.2.61 reject a 3MF file with no project settings. The Layout Tool leaves those settings out on purpose, because they replace your print profile.

## The colors are wrong

| What you see                                        | Fix                                                                                                                      | Why                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| The slicer shows only one filament.                 | Add the filaments by hand, or update Bambu Studio to 2.9.1 or later.                                                     | Bambu Studio 2.8.x on an empty plate does not add the filaments of the file. |
| The zones have the wrong colors.                    | Use <Ui k="binDesigner.colors.slicerHandoff.show" /> in the export dialog, and assign each filament to the correct slot. | The file does not set slot colors.                                           |
| The whole bin prints in one color.                  | Export the bin as 3MF.                                                                                                   | STL and STEP lose the colors.                                                |
| Two bins share a filament in a layout project file. | Nothing to fix. This is the expected result.                                                                             | Parts with the same color use the same filament.                             |

See [Slicer setup](./slicers#map-multi-color-zones-to-filaments).

## The export stops with an error

**Fix:** make the bin lower, or make the wall pattern bolder, or turn it off. The wall pattern is in <Ui k="binDesigner.group.appearance" />. Then export again.

**Why:** if the export of a bin times out or runs out of memory, the design is too complex for the geometry engine.

Does the message say that one project holds up to 16 colors? Then your layout has too many colors for one 3MF file, and no ZIP downloads. Use fewer colors, or export the layout as STL. See [The print list and ZIP export](./print-list-and-zip#if-part-of-the-export-fails).

For another error in the bin designer, click <Ui k="binDesigner.findCause.start" /> in the export window. It builds the export again with one feature off at a time, and names the feature or pocket that breaks it. Click <Ui k="binDesigner.findCause.turnOff" /> or <Ui k="binDesigner.findCause.hidePocket" />, then export again.

## Next steps

- [Fit and tolerances](./fit-and-tolerances): find the fit settings and the test prints.
- [Slicer setup](./slicers): open the files and map the colors.
- [The print list and ZIP export](./print-list-and-zip): learn what the layout ZIP holds.
