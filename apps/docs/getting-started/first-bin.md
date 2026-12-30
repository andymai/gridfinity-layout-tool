---
title: Design your first bin
description: 'Set the size of a bin, add compartments and a label tab, and export a print file.'
questions:
  - 'Can I make a bin with a round pocket for each of my 24 AA batteries?'
  - 'Grid dividers or Bento for one big and four small compartments?'
  - 'My caption is too long for the label tab. How do I make it fit?'
sources:
  - src/features/bin-designer/hooks/useDesignerFirstRun.ts
  - src/features/bin-designer/hooks/useDesignerInit.ts
  - src/features/bin-designer/components/DesignerPage/
  - src/features/bin-designer/components/panel/DimensionsSection/
  - src/features/bin-designer/components/CompartmentEditor/CompartmentEditor.tsx
  - src/features/bin-designer/components/panel/LabelTabsSection/
  - src/features/bin-designer/components/ExportDialog/
---

# Design your first bin

Let's make a bin for screws, from a blank design to a file in your slicer. You'll set its size, split it into compartments, add a label tab so you know what's inside, and export it.

You can follow along with a new design, or with the design that you made from a bin in the layout editor.

## Step 1: Open the bin designer

Click <Ui k="toolSwitcher.binDesigner" /> in the tool switcher at the top left. You can also open the [bin designer](https://gridfinitylayouttool.com/designer) directly, or press <kbd>Shift</kbd>+<kbd>D</kbd> in the layout editor.

On your first visit, a card titled <Ui k="binDesigner.quickstart.title" /> explains how the bin designer works. Click <Ui k="binDesigner.quickstart.dismiss" /> to close it, or make a change and it closes by itself. On a phone, the card does not show.

A new design starts as a bin that is 2 grid units wide, 2 grid units deep and 3 height units tall. The settings panel is on the left, and the 3D preview is on the right. The preview updates after each change, so you see what you get as you go.

<Screenshot id="getting-started-first-bin-designer" alt="The bin designer with the settings panel on the left and a 2 by 2 bin in the 3D preview on the right." spec="Bin designer, desktop 1440 px, new design with default values, quickstart card closed. Show the full window with the header, the settings panel and the preview." />

## Step 2: Name the design

The bin designer saves the design in your library, and it saves each change automatically. A name helps you find it later.

1. Click the design name in the header.
2. Type a new name, for example "Screw bin", and press <kbd>Enter</kbd>.

<Screenshot id="getting-started-first-bin-name" alt="Clicking the design name Untitled Bin in the header, typing Screw bin and pressing Enter." spec="Bin designer, desktop 1440 px, new design with default values. Click the design name in the header, type Screw bin and press Enter. Frame the left part of the header." />

## Step 3: Set the size

The size controls are at the top of the <Ui k="binDesigner.group.shape" /> group, under <Ui k="binDesigner.dimensions" />.

1. Set <Ui k="common.width" /> and <Ui k="common.depth" /> in grid units.
2. Set <Ui k="common.height" /> in height units.

Below the steppers, you see the outside size of the bin in millimeters. The <Ui k="binDesigner.interiorDimensions" /> line shows the room inside the walls: the width, the depth and the height, in millimeters. To swap the width and the depth, click the arrow button between the two steppers.

<Screenshot id="getting-started-first-bin-size" alt="Clicking the plus buttons of Width and Height makes the bin 3 by 2 and 4 units tall, and the size lines change. The preview then shows the larger bin." spec="Bin designer, desktop 1440 px, new 2 x 2 x 3 design. In close-up, click the plus of Width once and the plus of Height once. Cut to the 3 x 2 x 4 bin in the preview." />

::: tip
A 1 × 1 bin is 42 × 42 mm, and each height unit adds 7 mm. [Gridfinity in five minutes](../introduction/gridfinity-basics) explains the units.
:::

## Step 4: Add compartments

Open the <Ui k="binDesigner.group.interior" /> group. A new design already uses the <Ui k="binDesigner.interior.standard.title" /> card, so you can go straight to the steppers. On another design, click that card first.

1. Set <Ui k="binDesigner.columns" /> to the number of compartments from left to right.
2. Set <Ui k="binDesigner.rows" /> to the number of compartments from front to back.

The bin designer adds walls between the compartments, and a line below the steppers shows the size of each compartment in millimeters. You can use up to 12 columns and 12 rows.

<Screenshot id="getting-started-first-bin-compartments" alt="Clicking the Columns and Rows steppers to 3 columns and 2 rows, then the 3D preview of the bin with six compartments." spec="Bin designer, 3 x 2 bin, 4 height units. In the Interior group, set Columns to 3 and Rows to 2 in close-up, then show the bin in the preview." />

## Step 5: Add a label tab

A label tab is a small shelf at the back of each compartment. It holds the name of what's inside, so you can read it at a glance.

1. In the <Ui k="binDesigner.group.interior" /> group, turn on <Ui k="binDesigner.labelTabs" />.
2. Under <Ui k="binDesigner.labelText" />, type a name in the field for each compartment, for example "M3" or "M4".

<Screenshot id="getting-started-first-bin-label-tab" alt="Turning on Label tabs, then typing M3, M4, M5, M6, M8 and M10 in the label text fields. Enter moves to the next field. A close-up shows the tab with its text at the back of each compartment." spec="Bin designer, desktop 1440 px, 3 x 2 x 4 design with 3 columns and 2 rows of compartments. Turn on Label tabs, type the six captions with Enter between them, the preview beside the panel. Cut to a close-up of the bin seen from above the front." />

The tab uses the <Ui k="binDesigner.tabMode.text" /> style by default, so the text prints as part of the tab. Want one label across a full row of compartments? Click <Ui k="binDesigner.labelTextPerRow" />.

## Step 6: Export the print file

1. Click <Ui k="common.export" /> in the header. On a phone, it is at the bottom of the screen.
2. Under <Ui k="export.format" />, pick 3MF, STL or STEP.
3. Look at the name under <Ui k="export.fileName" />, and change it if you like.
4. Click the download button at the bottom of the window.

<Screenshot id="getting-started-first-bin-export" alt="Clicking Export in the header opens the Export window, with Format, File name, the print estimates and the Download STL button." spec="Bin designer, desktop 1440 px, the 3 x 2 x 4 Screw bin with six compartments and label tabs. Click the download icon in the header, then point at STL and Download STL. Frame the header and the window." />

The window also shows <Ui k="binDesigner.printEstimatesPla" />: the filament, the weight, the print time and the cost of the bin.

| Format | Pick it when                                                  |
| ------ | ------------------------------------------------------------- |
| STL    | Your slicer needs a plain mesh file. This is the default.     |
| 3MF    | You print in more than one color, or your slicer prefers 3MF. |
| STEP   | You want to change the bin in a CAD program.                  |

Not sure? Keep STL.

::: tip
Print this one bin before you print a drawer full. It tells you if the fit and your print settings are right, and a test print costs little.
:::

After the export, if your layout has no bins yet, the Export window shows <Ui k="binDesigner.exportBridge.action" />. Click it to open the layout editor with this bin, and choose its place in the drawer. The button shows only one time. It does not show again until you load the page again.

## Next steps

- [Plan your first drawer](./first-drawer): place this bin in a drawer layout
- [Compartments and dividers](../designer/compartments): bento layouts, removable dividers and compartments of different sizes
- [Labels and text](../designer/labels-and-text): text styles, swappable label plates and text on the floor
- [File formats](../printing/file-formats): more about STL, 3MF and STEP
- [Hand tools with custom pockets](../recipes/hand-tool-pockets): a solid bin with a pocket for each tool
