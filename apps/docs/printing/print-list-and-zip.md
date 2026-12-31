---
title: The print list and ZIP export
description: 'Count the bins of a layout, print a paper plan, and export all files in one ZIP.'
questions:
  - 'With 30 bins, is one 3MF project or STL files better for PrusaSlicer?'
  - 'Why does my ZIP hold 5 bin files when the layout has 18 bins?'
  - 'Can I print a paper plan of my layout to take to the drawer?'
sources:
  - src/shell/RightPanel/
  - src/features/print-export/
  - src/shell/layoutExport/
  - src/shell/Header/Header.tsx
  - src/features/baseplate/components/ExportPrinterQuestion/ExportPrinterQuestion.tsx
  - src/features/bin-designer/components/LayoutExportOffer/LayoutExportOffer.tsx
---

# The print list and ZIP export

Your layout is ready. Now you need to know what to print, and you need the files. The layout editor of the Gridfinity Layout Tool counts the bins for you and exports every file in one download. Here's how to read the print list, and what you'll find in the ZIP.

## Read the bin list

The <Ui k="rightPanel.binList" /> in the right panel of the layout editor is your print list. Bins in the stash don't appear in it.

| Column                               | What it shows                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| <Ui k="common.size" />               | The bin size in grid units, with the category colors and the label                                      |
| H                                    | The height in height units                                                                              |
| <Ui k="rightPanel.qtyAbbrev" />      | The number of these bins in the layout                                                                  |
| <Ui k="rightPanel.pcsAbbrev" />      | The number of printed pieces after a split. This column shows only when a bin is too large for the bed. |
| <Ui k="rightPanel.filamentAbbrev" /> | The filament estimate in meters                                                                         |

Bins share a row when they have the same size, height, label, category and linked design. A bin that extends into the drawer margin gets its own row.

Click a row to select those bins on the grid. To use the keyboard, press Tab to go to a row, then press Enter. A row that needs a split shows an arrow. Click it to see how the bin divides into pieces. A bin whose design turns off <Ui k="binDesigner.splitToFitBed" /> counts as one piece, and its row shows <Ui k="grid.exceedsPrintSizeWhole" />. The row of a slanted bin that is too large for the bed shows the same text.

<Screenshot id="printing-print-list-split-row" alt="The bin list with the Pcs column. The 6 by 1 Screwdrivers row is open below its arrow and shows its two 3 by 1 pieces." spec="Layout editor with a 6 by 4 drawer on a 180 mm print bed and ten bins, one of them 6 by 1. Click the 6 by 1 row in the Bin list, then press Escape to clear the selection. Crop to the bin list." />

A row can also show the number of label plates for the bins, or the warning <Ui k="print.row.blankLabelTabs" />. That warning means the label tabs will print with no text. It also shows when the bin label is too long for the tab, because a label that doesn't fit doesn't print.

Below the list you'll find the <Ui k="settings.nozzleSize" /> and a summary. The summary shows the print time, the cost, and the number of bins and pieces. It also shows the filament, and how much of a 1 kg spool you'll use. When you need more than one spool, it shows the number of spools, rounded up to the next tenth. See [Filament and time estimates](./estimates).

Want the list in a spreadsheet? Click <Ui k="rightPanel.copyForSpreadsheet" /> (the copy icon in the list header), then paste. Each value goes into its own cell.

<Screenshot id="printing-print-list" alt="The bin list in the right panel with four rows and the summary below them." spec="Layout editor with a 6 by 4 drawer and about ten bins of three sizes, one bin larger than the print bed. Right panel with the Bin list expanded, the Pcs column visible, and the summary at the bottom. Crop to the right panel." />

## Track what you've printed

A drawer can take many prints over days. Mark each bin when it comes off the printer, and the layout shows what is left.

- In the inspector, click <Ui k="inspector.markPrinted" />. Click it again to take the mark off.
- With two or more bins selected, click <Ui k="inspector.markAllPrinted" />. When every selected bin is printed, the button reads <Ui k="inspector.unmarkAllPrinted" />.
- In the bin list, click the check in a row. It shows how many bins of the row are printed, such as 1/3, and marks the rest. When the whole row is printed, the click takes the mark off every bin in it.

A printed bin shows a green check in its corner on the grid. Once a bin is printed, the summary shows how many bins are still to print.

A change to the height, the size or the linked design of a bin takes its mark off, because the bin you printed no longer matches. So does a change to its walls: an expansion into the space around it, a slant, or walls that reach into the drawer margin. A change to the layout's grid size, height unit or low-profile base takes the mark off every bin. A change to the baseplate padding takes it off each bin whose walls reach into that margin. So does a move or a drawer resize that takes such a bin off its edge, and a move of a bin that you expanded to fit. Any other move, a quarter turn of a plain bin on a square grid, or an expansion that leaves the walls as they were keeps the mark. So does a change to the inside of its linked design, such as its dividers, so mark that bin again yourself after a reprint. A duplicate of a printed bin starts without the mark.

## Print a paper copy

A paper plan is handy to take to the drawer.

1. In the header, click <Ui k="header.print" />.
2. Pick the layers to print.
3. Under <Ui k="print.options" />, pick what each bin shows. Turn on <Ui k="print.showBinList" /> to add the list.
4. Set <Ui k="print.orientation" />.
5. Click <Ui k="print.printNow" />.

<Screenshot id="printing-print-list-paper" alt="The Paper plan dialog. On the left are the layers, the options with Bin list turned on, and the page orientation. On the right is a preview of the page with the grid and the bin list. Print now is at the bottom." spec="Layout editor, Workbench sample, desktop 1440 by 1250 px. Click Print in the header, then turn on Bin list. Crop to the dialog." />

To print labels for the bins on a label maker, click <Ui k="print.makeLabels" /> in the same dialog. See [Labels for a label maker](./label-maker).

## Export the whole layout as one ZIP

1. In the header, click <Ui k="header.export" />. On a phone, it is in the bar at the bottom of the screen, or in the header when you turn the phone sideways. A dialog titled <Ui k="common.export" /> opens. Its first section is <Ui k="layoutExport.title" />.
2. Pick a format. See [File formats](./file-formats).
3. Set the file name. It names the ZIP, and the files inside take their names from each saved design.
4. Click <Ui k="layoutExport.download" />.

The download icon in the header of the <Ui k="rightPanel.binList" /> opens the same dialog.

If you never picked a printer and the bed is still the default 256 mm, the dialog can also ask <Ui k="baseplate.export.printerQuestion" /> It asks when a bin is linked to a saved design and the baseplate splits automatically, with <Ui k="baseplate.stackPrint.enable" /> off or STEP selected, and you can skip the question.

The bin designer offers the ZIP too. Open bins from a layout and download them. After the second bin with a different design, its export window stays open with a button to download all bins of the layout. If that design has label plates, download both the bin and the plates first. A lid downloaded without its bin doesn't count. The button opens this dialog with the format of your last download. It counts only the bins that are linked to a saved design, because the ZIP skips the others. It shows once until you reload the page, and only while one of these bins is not downloaded yet.

::: warning
Only a bin that is linked to a saved design has a 3D shape. The export skips all other bins, and the dialog tells you how many it skips. Create their designs first, or select a bin and choose a design for it. See [Saved designs and linked bins](../concepts/saved-designs).
:::

### Create the missing designs

When bins have no linked design, the dialog shows <Ui k="layoutExport.createDesigns" />. One click makes the designs, saves them to your library and links the bins to them. While you edit a shared layout together, the button does not show, because the others would not get the designs.

- Bins of the same width, depth and height share one plain design. Its name is its size, and its settings are your defaults for new bins. A slant in your defaults is left out, because the grid shows these bins upright.
- A bin with a custom shape gets a design with that shape, and a bin that extends into the drawer margin gets one with that overhang.
- Bins that have a linked design already do not change.
- One Undo in the layout editor removes the links. The new designs stay in your library.

To change what a bin prints as, open its design in the bin designer. See [Design your first bin](../getting-started/first-bin).

<Screenshot id="printing-print-list-export" alt="The export dialog of the layout editor, under Export layout, with the format, the file name and Download ZIP. A note says that bins not linked to a saved design are skipped, 2 of 12, above a button that creates the missing designs." spec="Layout editor, Workbench sample, ten of its twelve bins linked to saved designs. Click Export in the header. Crop to the dialog." />

## What the ZIP holds

A ZIP in STL or STEP looks like this:

```text
my-drawer.zip
├── manifest.txt
├── print-list.txt
├── bins/
│   ├── Screwdriver Bin_2x3x6_magnets x4.stl
│   ├── Screwdriver Bin_2x3x6_magnets x4_lid.stl
│   └── gridfinity_8x2x3/            (a bin split for the bed)
│       ├── A1.stl
│       └── B1.stl
├── labels/                          (label plate sheets)
└── baseplate/
    ├── gridfinity-baseplate-10x7_A1.stl
    ├── print-guide.txt
    └── assembly-map.png
```

- **manifest.txt** lists each bin file with its design, size, quantity and estimate. It also lists the bins that the export skipped.
- **print-list.txt** is the short version: how many times to print each file, label sheet and baseplate piece.
- **bins/** has one file for each design, not one for each bin. A file that you print more than once has the count at the end of its name, such as `x4`, so the slicer shows it too. In STL, the lid, dividers and other parts are separate files. In STEP, they are in the same file as the bin.
- The ZIP includes the linked bins in the stash, although the print list leaves them out. To keep a bin out of the ZIP, delete it from the stash.
- A bin that is too large for the bed gets its own folder, with one file for each piece. A bin whose design turns off <Ui k="binDesigner.splitToFitBed" /> stays one file.
- **labels/** has the swappable label plates, packed onto sheets of your bed size. Designs with the same text style share sheets, and each design keeps its own text size. In a 3MF export, the plate colors must match too. When two or more designs have plates, the Export window shows <Ui k="layoutExport.labelSheets.perDesign" />. Select it to print each design on its own sheets. To export the plates of one bin, see [Export the plates](../designer/label-plates#export-the-plates).
- **baseplate/** has the plate files, the print guide and the assembly map. See [Split for your print bed](../baseplates/splitting).

Two bins of one design can need different files. A bin gets a name that ends in its grid position, such as `_pos2-0`, when it extends into the drawer margin, has its own slant, or stands turned on a grid that is not square. The manifest lists where each of those files goes. A bin that prints its layout label gets that label in its file name. If two files get the same name, the second one ends in `-2`.

### A 3MF export is one project file

With 3MF, the ZIP holds one `.3mf` project file in place of the folders. It holds every part of the layout, placed on build plates of your bed size, with the colors of each part. Each part that you print more than once has the count in its name, and the lid, dividers and split pieces of a bin start with the name of the bin. The ZIP also holds `manifest.txt`, `print-list.txt`, and the baseplate print guide and assembly map. See [Slicer setup](./slicers#open-a-layout-project-file).

### If part of the export fails

Don't worry: the Layout Tool still downloads what it can.

- If the 3D engine crashes on a bin, the export builds that bin again. If the engine crashes a second time, the ZIP leaves out the bin and its label plates. A message names its design and stays until you close it.
- If a tool holder fails, the ZIP leaves it out. A message tells you how many are missing and stays until you close it.
- If a label sheet fails, the ZIP leaves out all label sheets. A message tells you and stays until you close it.
- If the baseplate fails, you get the bins only, and a message tells you.
- If a custom split has a piece that is too large for the bed, the message names the pieces.
- If no bin design loads, you get the baseplate only.

A 3MF export is different, because all the parts are in one project file. If the Layout Tool can't make that file, you get no ZIP, and a message tells you why. One project holds up to 16 colors. If your layout has more, use fewer colors, or export the layout as STL.

## Next steps

- [Slicer setup](./slicers): open the files in Bambu Studio, OrcaSlicer or PrusaSlicer.
- [Filament and time estimates](./estimates): learn what the numbers in the list mean.
- [Troubleshooting prints](./troubleshooting): find out why a file is not in the ZIP.
