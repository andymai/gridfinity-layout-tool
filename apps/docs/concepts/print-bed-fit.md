---
title: Fitting the print bed
description: 'See how the Layout Tool checks each part against your print bed, and how it splits a large part.'
questions:
  - 'My plate splits in 6 for my 220 mm bed. Can I test the joints first?'
  - 'Can the plate pieces for my 235 mm bed come out the same shape?'
  - 'The fit test for my long tool bin has a seam through a pocket. Why?'
sources:
  - src/core/constants.ts
  - src/core/bedFit.ts
  - src/shared/utils/binSplitFit.ts
  - src/shared/utils/flatPartSeams.ts
  - src/features/bin-inspector/components/Inspector/SplitWarning/
  - src/features/bin-designer/hooks/useLayoutPrintBed.ts
  - src/features/bin-designer/components/panel/SplitOptionsSection/
  - src/features/baseplate/components/BaseplatePanel/SplitViewStrip.tsx
  - src/features/baseplate/utils/splitPlanner.ts
  - src/features/bin-designer/components/ExportDialog/ExportDialog.tsx
  - src/shell/layoutExport/planLayoutBinExport.ts
  - src/features/baseplate/components/BaseplatePage/BaseplatePage.tsx
---

# Fitting the print bed

Every printer has a largest part that it can print. Tell the Gridfinity Layout Tool your print bed size, and it checks each bin and each baseplate against it. When a part is too large, it tells you, and it can split the part into pieces that fit. Here's how the check works and where to set the bed size.

## One bed size for each layout

The **print bed size** is a width and a depth in millimeters. The default is a 256 mm square bed, and you can set any size from 42 mm to 3000 mm. The width and depth fields have a chain icon. Click the chain to unlink them for a bed that is not square. In the layout editor, the baseplate generator and <Ui k="settings.tabs.defaults" />, <Ui k="printBedInput.printerLabel" /> lists common printers. Pick yours, and the width and depth fill in.

The bed size belongs to the layout. All three tools show the same value, and the layout ZIP export uses it too. Change it in one tool, and the other tools use the changed value.

| Where                       | Group or tab                                                                     | Field                                   |
| --------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| Layout editor               | <Ui k="common.physicalUnits" /> in the left panel                                | <Ui k="sidebar.printBed" />             |
| Bin designer                | <Ui k="binDesigner.group.shape" />, then <Ui k="binDesigner.printFit.heading" /> | <Ui k="settings.printBed" />            |
| Baseplate generator         | <Ui k="common.physicalUnits" />                                                  | <Ui k="baseplate.printBedSize" />       |
| <Ui k="sidebar.settings" /> | <Ui k="settings.tabs.defaults" />                                                | <Ui k="settings.defaultPrintBedSize" /> |

The value in <Ui k="settings.tabs.defaults" /> applies only to layouts that you create after you change it.

## How the fit check works

The Layout Tool measures the part in millimeters and tries three placements on the bed:

1. Square to the bed, as the part sits in the layout.
2. Turned 90°.
3. At an angle, across the bed.

A long, narrow part can fit at an angle when it doesn't fit square. Think of a long ruler that fits from corner to corner on a small desk. For example, a 63 mm × 294 mm part is too long for a 256 mm bed both ways round, but it fits at 45°. When a bin fits only at an angle, the bin designer tells you to turn it in your slicer, or to split it.

An overhang counts in the check. An **overhang** makes the body larger than its grid cells. So a bin that fits by its grid size can still be too large to print.

## When a bin is too large

In the layout editor, a bin that doesn't fit shows <Ui k="grid.split" /> or a warning mark on the grid. On a desktop, the inspector shows <Ui k="inspector.split.title" />, with the size of the bin and the size of the bed. On a phone, the inspector shows the number of pieces. The print list counts each piece, so your totals stay right.

<Screenshot id="concepts-print-bed-layout-split" alt="A 6 by 1 bin in a layout with a 180 mm print bed shows a warning mark on the grid. A click selects it, and the inspector shows Oversized for print bed: the bin does not fit the bed, so it prints in pieces." spec="Clip. Layout editor, drawer 6 × 3, print bed 180 mm, a 6 × 1 bin in the front row. The grid, a click on the bin, then a close-up of the inspector card." />

In the bin designer, the split options appear in the <Ui k="binDesigner.group.shape" /> group when the bin needs a split. The bin splits along the width, the depth or both. Two kinds of connectors hold the pieces together:

- <Ui k="binDesigner.splitConnectors" /> adds a joint with a 45° slope in the floor, so the pieces line up. A bin with a lightweight floor has no solid floor for it.
- <Ui k="binDesigner.splitWallConnectors" /> adds keys in the walls.

After you print, put the pieces together on a flat surface. The floor joint lines up the pieces. If you turned on <Ui k="binDesigner.splitWallConnectors" />, the wall keys press together too. Glue the joint with a glue for plastic, such as superglue. Then let it set before you put the bin in the plate.

The connectors get larger for a nozzle wider than 0.4 mm, so they stay printable. To check the fit before you print, open <Ui k="previewBar.takeApart" /> in the preview and switch <Ui k="previewBar.pieces" /> between <Ui k="previewBar.together" /> and <Ui k="previewBar.apart" />. <Ui k="previewBar.together" /> shows the size of the whole bin. <Ui k="previewBar.apart" /> shows the width and depth of each piece on its label. In the export dialog, <Ui k="binDesigner.splitExport.enableSplit" /> writes one file for each piece into a ZIP file.

By default, the bin splits into pieces of the same size. A 5-unit bin on a bed that fits 3 units splits into two 2.5-unit pieces, so the cut goes through a row of feet. Choose <Ui k="splitMode.gridLines" /> to cut only between the feet: that bin splits into a 3-unit and a 2-unit piece, and each piece sits in a baseplate on its own. Set it for every bin under <Ui k="settings.splitting" /> in the print settings, in the print list or in the layout export dialog. A bin design can choose for itself in its split options: <Ui k="splitMode.default" /> follows the app setting, and <Ui k="splitMode.equal" /> or <Ui k="splitMode.gridLines" /> keeps that choice for the design whatever the app setting is. A plain bin in a layout, with no design, follows the app setting. A half-unit foot stays whole, on the side where the bin has it. This can add one piece: a 9-unit bin on a bed that fits 4.5 units splits into three 3-unit pieces, not two. A hollow bin keeps pieces of the same size when grid lines would leave a middle piece with no walls, and the bin designer tells you so. The print list, the layout's 3D view and the layout ZIP show and cut the same pieces.

A slanted bin can't split, because a cut would cross its body at an angle. The top of a slanted bin leans past its grid cells, and the check counts that lean. When a slanted bin is too large, the grid shows <Ui k="grid.oversized" /> or a warning mark, and the print list shows <Ui k="grid.exceedsPrintSizeWhole" />. Use a smaller angle or make the bin smaller.

A lid splits with its bin. The export cuts the lid into parts that fit the bed, with small tongues that line up the parts. If the export can't cut a lid, it writes the lid as one part. [The lid is too large for your print bed](../designer/lids#the-lid-is-too-large-for-your-print-bed) shows how to put them together.

A sliding tray and a separate handle rest split the same way. A part can be larger than a bin that fits, such as a tray that is wider than its bin. The export cuts that part too. When you export an oversized bin in one piece, its parts stay in one piece. A STEP export of a whole bin is one assembly file, and its parts stay in one piece too. The detachable feet of a bin print together in one row, which the export doesn't split. If the row is longer than your bed, split the file into objects in your slicer and arrange them.

<Screenshot id="concepts-print-bed-split-bin" alt="A 6 by 2 bin that is too long for a 180 mm print bed, assembled in the bin designer preview. In Take apart, a click on Apart shows its two pieces." spec="Clip. Bin designer, layout print bed 180 × 180, bin 6 × 2 × 3u, standard base, stacking lip on. The assembled bin, a close-up of Take apart and a click on Apart, then the two pieces apart." />

### Print a large bin in one piece

Each bin design has the switch <Ui k="binDesigner.splitToFitBed" />. It is on by default, and it shows with the split options when the bin is too large for the bed. Turn it off when you want to cut the bin in your slicer, for example with a dovetail joint of your choice. When the switch is off, the bin designer, the print list and the layout ZIP keep each bin of that design in one piece:

- The export dialog of the bin designer tells you that the bin is larger than the bed, and offers no split.
- On the grid, the bin shows <Ui k="grid.oversized" /> instead of <Ui k="grid.split" />. The inspector and the print list tell you that the bin prints in one piece.
- The layout ZIP writes one file for the bin, and the manifest tells you to split it in your slicer.

<Screenshot id="concepts-print-bed-one-piece" alt="A 6 by 2 bin on a 180 mm print bed shows as two pieces in the bin designer preview. A click turns off Split to fit the print bed. The panel then says that the bin is larger than the bed and exports in one piece, and the preview shows one whole bin." spec="Clip. Bin designer, layout print bed 180 × 180, bin 6 × 2 × 3u. The two pieces apart, a close-up click on Split to fit the print bed, then the whole bin." />

The switch is part of the design, so it applies to each bin of that design, in each layout. Baseplates still split as before. When the switch is off, it stays in the <Ui k="binDesigner.group.shape" /> group even for a bin that fits, so you can turn it on again.

## When a baseplate is too large

The baseplate generator splits a large baseplate into pieces for you. It shows the number of pieces, and how many times you must fill the print bed to print them all. The split leaves room on the bed for the connector tongues.

By default, the pieces sit loose. You can pick a connector style that locks them together, and you can move the split lines. If a piece is larger than the bed, the baseplate generator stops the export until you change the split. [Split for your print bed](../baseplates/splitting) shows how.

A drawer shape changes the pieces of a split plate: each piece follows the outline, and a seam that the shape crosses gets no connector. See [Drawers that are not rectangles](../baseplates/odd-shaped-drawers#split-a-shaped-plate).

## When it goes wrong

### A bin too large for your printer doesn't split

Open the layout that the bin belongs to, and check <Ui k="sidebar.printBed" /> in the <Ui k="common.physicalUnits" /> group. Set it to the bed of your printer.

The bin designer checks the bin against the print bed of the open layout. The value in <Ui k="settings.tabs.defaults" /> only applies to layouts that you create later.

### The export says the bin fits only when laid diagonally

Export it whole, and turn it diagonally on the bed in your slicer. To print it in pieces instead, tick <Ui k="binDesigner.splitExport.enableSplit" /> in the export dialog. For a bin that fits only at an angle, <Ui k="binDesigner.splitExport.enableSplit" /> starts off.

<Screenshot id="concepts-print-bed-diagonal" alt="The export dialog for a 1 by 7 bin and a 256 mm print bed. A note says that the bin fits only when laid diagonally, and Split into pieces is clear." spec="Bin designer, bin 1 × 7 × 3u, print bed 256 mm. Export dialog open. Crop from the dialog title to the split note." />

### You want to split a part in your slicer

For a bin design, turn off <Ui k="binDesigner.splitToFitBed" />. Each bin of that design then prints in one piece, in the bin designer, the print list and the layout ZIP. See [Print a large bin in one piece](#print-a-large-bin-in-one-piece). For one export only, clear <Ui k="binDesigner.splitExport.enableSplit" /> in the export dialog instead.

For a baseplate, clear <Ui k="baseplate.export.enableSplit" /> in the export dialog of the baseplate generator. That box isn't there while <Ui k="baseplate.stackPrint.enable" /> is on.

### A baseplate piece doesn't fit the bed

Click <Ui k="baseplate.export.splitForBed" /> in the export dialog, or move your split lines so that each piece fits. The dialog and the split view name the pieces that are too large. You can download the plate when every piece fits.

## Next steps

- [Split for your print bed](../baseplates/splitting): set connectors and split lines for a large baseplate
- [The print list and ZIP export](../printing/print-list-and-zip): see the pieces of each bin in the print list
- [Size and shape](../designer/size-and-shape): change a bin so that it fits your printer
- [Units and sizes](./units): see how grid units convert to millimeters
