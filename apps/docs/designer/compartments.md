---
title: Compartments and dividers
description: 'Divide a bin into compartments with fixed, diagonal, leaning or removable dividers, and raise the floor of a compartment.'
questions:
  - 'My soldering kit has tips and an iron. Can each sit at its own depth?'
  - 'My divider pieces are 1 mm thick. Lap or insert joints at the cross?'
  - 'My divider pieces are too tight in the bin I printed. Do I reprint it?'
sources:
  - src/features/bin-designer/components/panel/InteriorSection/
  - src/features/bin-designer/components/CompartmentEditor/
  - src/features/bin-designer/components/SlotConfigurator/
  - src/features/bin-designer/components/BentoWorkspace/
  - src/features/bin-designer/types/compartments.ts
  - src/features/bin-designer/types/dividers.ts
  - src/features/bin-designer/utils/dividerAngle.ts
  - src/features/bin-designer/utils/compartmentDimensions.ts
  - src/features/bin-designer/utils/bentoDraw.ts
  - src/shared/utils/raisedShapes.ts
  - src/features/bin-designer/constants/gridfinity.ts
  - src/features/bin-designer/utils/validation.ts
  - src/features/bin-designer/store/slices/paramSlice/compartmentActions.ts
  - src/shared/utils/slottedFillet.ts
  - src/shared/utils/slotMath.ts
  - src/shared/utils/authoredDividerMath.ts
---

# Compartments and dividers

Screws, washers and nuts in one open bin end up as one big mix. Dividers fix that. In the Gridfinity Layout Tool, you can split a bin into a neat grid or draw compartments of any size. You can also tilt dividers for cutlery, or print dividers that you can move later.

Everything on this page is in the <Ui k="binDesigner.group.interior" /> group of the bin designer. Start by picking one of four interior styles:

| Style                                          | What you get                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.interior.standard.title" /> | A grid of compartments with fixed walls. Merge cells for larger compartments.          |
| <Ui k="binDesigner.interior.bento.title" />    | Compartments of any size that you draw on a canvas.                                    |
| <Ui k="binDesigner.interior.slotted.title" />  | Slots in the walls, and separate divider pieces that you push into them.               |
| <Ui k="binDesigner.interior.solid.title" />    | A solid bin with cutouts in the shape of your tools. See [Cutouts](../cutouts/basics). |

The first three styles need a rectangular footprint. Not sure which to pick? Start with <Ui k="binDesigner.interior.standard.title" />. You can move to <Ui k="binDesigner.interior.bento.title" /> later and keep your compartments.

## Set up the compartment grid

1. Pick <Ui k="binDesigner.interior.standard.title" />.
2. Set <Ui k="binDesigner.columns" /> and <Ui k="binDesigner.rows" />, from 1 to 12 each.
3. Read the size of the smallest compartment under the steppers.

<Screenshot id="designer-compartments-setup" alt="Columns goes from 1 to 3 and Rows from 1 to 2. The size under the steppers changes to 39.8 x 39.9 mm, and the preview shows a bin with six compartments." spec="Bin designer, bin 3 x 2 x 4. In close-up, click plus twice for Columns and once for Rows, then show the bin from above." />

<Ui k="binDesigner.columns" /> make dividers that run from front to back, and <Ui k="binDesigner.rows" /> make dividers that run from left to right. To turn the dividers the other way, swap the two numbers. For example, change 3 columns and 1 row to 1 column and 3 rows.

Know the size you need instead? Open <Ui k="binDesigner.compartmentEditor.setBySize" /> and type the smallest opening you need in millimeters. The bin designer picks the largest number of columns and rows that keeps every compartment at that size or larger. The compartments at the edges can be [a little wider](#why-the-inner-compartments-are-smaller-than-the-outer-ones).

With two or more compartments, two more controls appear:

- <Ui k="binDesigner.dividerThickness" />: the thickness of each divider, from 0.4 to 2.6 mm.
- <Ui k="binDesigner.dividerHeight" />: <Ui k="binDesigner.dividerAutoHeight" /> or a height in millimeters, up to the wall top. With the stacking lip on, <Ui k="binDesigner.dividerAutoHeight" /> stops just below the feet of a bin stacked on top. Turn off <Ui k="binDesigner.dividerAutoHeight" /> to type a height.

A compartment cannot be smaller than 5 mm. When you change the grid, the bin designer moves compartment labels by position, and tells you if it clears some.

## Set exact compartment sizes

Need compartments of different sizes? Type them in millimeters:

1. Open <Ui k="binDesigner.exactSizes.title" /> under the grid. <Ui k="binDesigner.interior.bento.title" /> has it too.
2. Click <Ui k="binDesigner.exactSizes.addColumn" /> or <Ui k="binDesigner.exactSizes.addRow" /> until you have the number you need.
3. Type the inside width of each column, from left to right, and the inside depth of each row, from front to back.

One column and one row take the space that is left. Click <Ui k="binDesigner.exactSizes.rest" /> next to a different one to choose which. For compartments of 20 mm, 20 mm and the rest, use three columns, and type 20 in the first two.

If a size does not fit, a message under the list tells you why, and the bin stays as it was. When a divider has to leave the grid, the bin moves to <Ui k="binDesigner.interior.bento.title" />. Set the bin size and <Ui k="binDesigner.dividerThickness" /> first, because a change to them moves the dividers. Merged, tilted or leaning dividers have no single column and row sizes, so the list does not show for them.

[Ask AI](../getting-started/ask-ai) can set the sizes too, for example "put the divider so one side is 54 mm wide". Its card lists the inside width of each column and the inside depth of each row.

### Why the inner compartments are smaller than the outer ones

The dividers stand on evenly spaced lines, and each one takes half its thickness from the compartment on each side. An inner compartment has a divider on both sides, and an outer one has a divider on one side only. So with three or more columns, the outer ones are wider by half the <Ui k="binDesigner.dividerThickness" />: 0.6 mm for a 1.2 mm divider. Rows work the same way.

To make all compartments the same size:

1. Open <Ui k="binDesigner.exactSizes.title" /> and add up the widths in the list.
2. Divide the sum by the number of columns.
3. Type the result in every column but the last one, which takes the space that is left.

For equal rows, turn off the label tabs first. A label tab can't hang on a divider that is off the grid.

## See the size of a compartment

Point at a cell in the grid, or at a compartment in the 3D preview, to see its inside width, depth and height. To keep the size on screen, click the compartment in the 3D preview. You can then [change its width and depth right there](../concepts/preview-and-export#change-a-size-on-the-model). To let it go, click it again or press <kbd>Esc</kbd>. To show the size of every compartment at once, open <Ui k="previewBar.display" /> in the preview and turn on <Ui k="previewBar.compartmentSizes" />.

<Screenshot id="designer-compartments-size" alt="In Display, Compartment sizes turns on. Then the top view of a bin with two compartments shows the width and the depth inside each one." spec="Bin designer, bin 2 x 1 x 3 with two compartments, top view. In close-up, open Display in the preview and turn on Compartment sizes, then show the bin." />

## Merge and split compartments

1. Drag across two or more cells. When you let go, they merge into one compartment.
2. To split a merged compartment again, click it.

[Ask AI](../getting-started/ask-ai) can merge compartments too, for example "merge the two front compartments". It can do that in one step with a new grid or with exact sizes. The card shows how many compartments merge, and it tells you when a new grid removes the merges that you made. It cannot split a compartment, so click that one yourself.

A merge keeps the dividers next to it that you shifted, tilted or leaned. When it joins pieces with equal settings into one longer divider, that divider gets the same settings, so a tilt has a smaller angle. The divider goes back to straight on the grid line when its pieces differ, or when a compartment beside it is not a rectangle.

A merged compartment is always a rectangle. Made a mess? <Ui k="common.reset" /> above the grid sets all compartments back to a uniform grid.

<Screenshot id="designer-compartments-grid" alt="A drag across the two top left cells of a 4 by 3 compartment grid merges them into one compartment. The bin then shows one long compartment at the back left." spec="Bin designer, bin 4 x 3 x 6 with Grid dividers, 4 columns and 3 rows. Close-up of the compartment grid: drag across the two top left cells to merge them. Cut to the bin." />

## Tilt and lean dividers

<Ui k="binDesigner.angledDividers.title" /> makes wedge-shaped compartments, for example for cutlery that gets narrower at one end. The toggle is under the compartment grid.

1. Turn on <Ui k="binDesigner.angledDividers.title" />.
2. Click a divider on the grid, or pick it in the list.
3. Set <Ui k="binDesigner.angledDividers.angleLabel" /> to turn the divider in plan, up to 60°.
4. Set <Ui k="binDesigner.angledDividers.leanLabel" /> to stand the divider over, so contents rest at a slope.

<Screenshot id="designer-compartments-diagonal" alt="Diagonal dividers is turned on, and the divider between Comp 1 and Comp 2 is picked in the list. Angle and Lean are set to 15°. The bin then shows the divider at an angle, and it leans to one side." spec="Bin designer, bin 3 x 4 x 4 with Grid dividers, 2 columns and 1 row. Close-up of the Interior group under the compartment grid: turn on Diagonal dividers, pick the divider in the list, click the 15° Angle preset, then the 15° Lean preset. Cut to the bin from a little higher than the default view." />

The lean has a limit for each compartment, and the panel shows it with the clear opening. <Ui k="binDesigner.angledDividers.applyLeanToAxis" /> copies the lean to the other dividers that run the same way. <Ui k="binDesigner.angledDividers.fineTune" /> holds a <Ui k="binDesigner.angledDividers.shiftLabel" /> control that moves the divider. To start over, click <Ui k="binDesigner.angledDividers.resetToStraight" />.

A straight divider that ends at another straight divider follows it when that one is shifted as a whole, so the two still meet. In other places where a moved divider no longer meets the wall at its end, the bin designer adds a short wall. It adds none when the divider leans. A compartment whose sides stay straight keeps its scoop.

::: warning
Look at your scoops and label tabs after you tilt a divider. The bin designer removes scoops, label tabs and inserts along a tilted divider.
:::

## Draw compartments with Bento

Bento gives you a large canvas where you draw each compartment, like a bento box. It needs a wide screen. On a small screen, the card shows the grid editor of <Ui k="binDesigner.interior.standard.title" /> instead.

1. Pick <Ui k="binDesigner.interior.bento.title" /> and click <Ui k="binDesigner.openBentoWorkspace" />.
2. On an empty canvas, choose the drawing grid. Compartments snap to it.
3. Drag on the canvas to draw a compartment.
4. Drag a compartment to move it, or pull its handles to change its size.

<Screenshot id="designer-compartments-bento-draw" alt="Bento is picked, and Bento workspace is clicked. On the empty canvas, the 8×6 grid is picked, and three compartments are drawn with drags. The right handle of the last one is pulled to make it wider. The bin then shows the three compartments." spec="Bin designer on a wide window, bin 4 x 3 x 6. Close-up of the Interior cards: pick Bento, click Bento workspace. Cut to the canvas: pick 8×6, draw three compartments, pull the right handle of the last one. Cut to the bin." />

A few more moves:

- <kbd>Alt</kbd>+drag a compartment to make a copy.
- Drop a compartment on the <Ui k="binDesigner.bento.stashTitle" /> shelf to keep it for later. The shelf holds up to 36 compartments.
- Use <Ui k="binDesigner.bento.wallsTitle" /> in the compartment panel to shift or turn a wall between two compartments.
- Type an exact <Ui k="binDesigner.bento.widthField" /> or <Ui k="binDesigner.bento.depthField" /> in the compartment panel. The panel moves the wall to one drawn compartment next to it. For Width, that compartment must have the same depth. For Depth, it must have the same width. A leaning wall, or a shifted wall that meets the moved one, locks the size. The panel moves the right or back wall first, so you can size compartments from left to right. The last compartment gets the space that remains.
- To give one compartment its own color, go to <Ui k="common.color" /> in the compartment panel. Pick <Ui k="binDesigner.cutouts.color.floor" /> or <Ui k="binDesigner.cutouts.color.floorAndWalls" />. The color prints in a second filament.

Each empty cell prints as its own small pocket. Turn on <Ui k="binDesigner.bento.mergeBackground" /> to make one pocket from each open area instead.

<Screenshot id="designer-compartments-bento" alt="The Bento workspace with five drawn compartments of different sizes and the compartment panel open." spec="Bin designer on a desktop window, Interior group open, bin 4 x 3 x 6. Pick Bento and open the Bento workspace. Draw five compartments of different sizes, including one L shape. Select one compartment so the compartment panel shows its Floor raise. Capture the full workspace." />

### Remove part of a divider

A divider stands only between two different compartments. Fuse the two, and the wall between them goes while the other dividers stay. This is also how you make an L-shaped, S-shaped or U-shaped compartment.

1. In the <Ui k="binDesigner.openBentoWorkspace" />, draw each compartment that you want to fuse.
2. Click the first compartment.
3. <kbd>Shift</kbd>+click a second one that touches it.

For example, fuse the two front compartments of a 2 x 2 grid. The divider between left and right then stops halfway, at the divider that runs across the bin.

Want a divider that stops in the open, with one compartment around it? Draw a thin rectangle with <Ui k="binDesigner.raisedShapes.title" /> instead. It can be as tall as a divider at <Ui k="binDesigner.dividerAutoHeight" />. See [Stand pegs and walls on the floor](#stand-pegs-and-walls-on-the-floor).

## Raise a compartment floor

Small things in a deep compartment are hard to pick out. <Ui k="binDesigner.bento.floorRaise" /> lifts the floor of one compartment, so a short item sits nearer the rim. Tall items in other compartments keep the full depth.

1. In the <Ui k="binDesigner.openBentoWorkspace" />, select a compartment.
2. Drag <Ui k="binDesigner.bento.floorRaise" /> to the height you need, in millimeters.

<Screenshot id="designer-compartments-floor-raise" alt="The bin shows five compartments of full depth. The narrow Tips compartment is clicked on the Bento canvas, and Floor raise is dragged to 24 mm in the compartment panel. The bin then shows the Tips compartment with its floor near the rim." spec="Bin designer on a wide window, the soldering kit bin with five labeled compartments in the Bento workspace. Start on the bin from a little higher than the default view. Close-up of the canvas and the compartment panel: click the Tips compartment, drag Floor raise to 24 mm. Cut to the bin again." />

The raised floor is solid, and the infill of your slicer keeps it light. The bin designer keeps at least 3 mm of depth above the raised floor. A finger scoop climbs from the raised floor. For a <Ui k="binDesigner.interior.standard.title" /> bin, pick <Ui k="binDesigner.interior.bento.title" />: the compartments stay the same, and you get the same control.

## Stand pegs and walls on the floor

A peg, a spine or a short wall can stand up from the floor of a <Ui k="binDesigner.interior.standard.title" /> or <Ui k="binDesigner.interior.bento.title" /> bin. On the card, click <Ui k="binDesigner.raisedShapes.title" />, and draw the shapes on the floor. Each shape has its own height. [Pegs and spines on the floor of a bin](../recipes/pegs-and-spines) shows the steps.

## Use removable dividers

Not sure how you'll split the bin yet? <Ui k="binDesigner.interior.slotted.title" /> cuts slots into the walls. The divider pieces print separately and slide into the slots, so you can move them later. The export includes the pieces, and an STL export with pieces downloads as a ZIP file.

1. Pick <Ui k="binDesigner.interior.slotted.title" />.
2. Under <Ui k="binDesigner.slotLayout" />, pick <Ui k="binDesigner.slotLayoutEven" />.
3. Pick a <Ui k="binDesigner.slotDirection" />. Pick <Ui k="binDesigner.slotBoth" /> for pieces in both directions.
4. Set <Ui k="binDesigner.slotSpacing" />, from 10 to 50 mm.
5. Set the height, thickness and fit of the pieces.

<Screenshot id="designer-compartments-removable" alt="Removable dividers is picked, with Even spacing and Both. Each Compartment width is set to 40. The bin then shows slots in its walls, and the divider pieces lie beside it." spec="Bin designer, bin 3 x 3 x 4. Close-up of the Interior group: pick Removable dividers, Even spacing and Both, then type 40 in each Compartment width box. Cut to the bin from above." />

For pieces in one direction only, pick <Ui k="binDesigner.slotVertical" /> or <Ui k="binDesigner.slotHorizontal" />.

The divider pieces have these controls:

| Control                                   | Range or default                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.dividerHeight" />      | <Ui k="binDesigner.dividerAutoHeight" />, or 5 mm up to the auto height                                                      |
| <Ui k="binDesigner.dividerThickness" />   | 0.8 to 2.4 mm, default 1.6 mm                                                                                                |
| <Ui k="binDesigner.dividerClearance" />   | 0 to 0.3 mm, default 0.25 mm. Changes the bin: wider slots and floor groove.                                                 |
| <Ui k="binDesigner.dividerPieceFit" />    | 0 to 0.3 mm, default 0 mm. Changes only the pieces: thinner where they sit in a slot or the floor groove, and wider notches. |
| <Ui k="binDesigner.dividerFloorGroove" /> | On by default: a 0.8 mm channel in the floor holds the bottom edge.                                                          |

To draw your own grid, pick <Ui k="binDesigner.slotLayoutCustom" />. Its <Ui k="binDesigner.customMerge" /> and <Ui k="binDesigner.customSplit" /> controls shape the grid. The bin designer then makes pieces that match the grid you drew.

The walls must be 0.8 mm or thicker for slots. Removable dividers turn off the compartment grid, label tabs and the finger scoop. You cannot use them with tilted dividers or a <Ui k="binDesigner.base.bodyType.nesting" /> body.

With <Ui k="binDesigner.extraWallHeight" />, the slots run up to the raised rim, so the pieces still go in from the top. The automatic height of the pieces doesn't change.

An [interior fillet](./getting-things-out#round-the-inside-with-an-interior-fillet) works with removable dividers. It rounds the outer walls, and each wall slot follows the curve down into the floor. The end of a piece that goes into a wall slot gets a round bottom corner to fit the curve. When a piece has one round end, put that end into the wall slot.

### Which divider pieces the export holds

- With <Ui k="binDesigner.slotLayoutEven" />, the export holds one piece of each kind. The preview shows sample pieces beside the bin. Print a copy for each pair of slots that you want to fill.
- With <Ui k="binDesigner.slotLayoutCustom" />, the export holds every piece, with a number in its name, such as `divider-01`. The preview shows no loose pieces. It shows a line with the same number where each piece goes.

### Fix the fit of the pieces

<Ui k="binDesigner.dividerClearance" /> changes the bin, so set it before you print the bin. <Ui k="binDesigner.dividerPieceFit" /> changes only the pieces. If the pieces are too tight in a bin that you printed, raise <Ui k="binDesigner.dividerPieceFit" /> and print the pieces again. You do not print the bin again.

To find the value before you print all the pieces, print the fit test:

1. Under the divider controls, click <Ui k="binDesigner.dividerFitSample.button" />.
2. Print the file. It has a short part of the bin wall with one slot, cut the same as in the bin, and a short piece with your <Ui k="binDesigner.dividerPieceFit" />.
3. Push the piece down the slot. Near the floor, it must click under the catch.
4. If the piece is too tight, raise <Ui k="binDesigner.dividerPieceFit" />. If it does not click, lower it. Then export the test again and print only the piece.

The pieces print flat, so <Ui k="binDesigner.dividerPieceFit" /> changes them in whole layers. At a 0.2 mm layer height, change the value in steps of 0.1 mm. The test does not show if a piece is too long for the bin.

<Ui k="binDesigner.dividerPieceFit" /> cannot make a piece thicker. If the pieces are loose at 0 mm, lower <Ui k="binDesigner.dividerClearance" /> and print the bin again.

### Interlock cross dividers

When you pick <Ui k="binDesigner.slotBoth" />, <Ui k="binDesigner.slotCrossStyle" /> sets how the two sets of pieces meet:

- <Ui k="binDesigner.slotCrossLap" />: full-length pieces in both directions with notches that lock them together.
- <Ui k="binDesigner.slotCrossInsert" />: full-length pieces in one direction, with short pieces between them. Pick the long direction in <Ui k="binDesigner.slotLongDirection" />. Use a divider of 1.2 mm or thicker.

With interlocking pieces, <Ui k="binDesigner.slotPartialStyle" /> gives shorter pieces too:

- <Ui k="binDesigner.slotPartialFull" />: one wall-to-wall piece for each slot.
- <Ui k="binDesigner.slotPartialSnappable" />: each piece has score lines, so you can snap it to length. Use a divider of 1 mm or thicker.
- <Ui k="binDesigner.slotPartialLengthSet" />: a set of pieces that span one or more compartments, each with the correct notches.

## When it goes wrong

### The dividers stop below the rim

Turn off <Ui k="assembledHeight.stackingLip" /> in the <Ui k="binDesigner.group.top" /> group. Dividers at <Ui k="binDesigner.dividerAutoHeight" /> then reach the rim, but other bins can't stack on this one.

With the lip on, <Ui k="binDesigner.dividerAutoHeight" /> stops a little below the wall top, because a bin stacked on top puts its feet just above the dividers. To go higher, turn off <Ui k="binDesigner.dividerAutoHeight" /> and type a height. The field takes values up to the wall top. A taller divider can touch the feet of a stacked bin. See [Stacking](./stacking#turn-the-stacking-lip-on-or-off).

### The bin has no slots for the removable dividers

Set <Ui k="binDesigner.wallThickness" /> to 0.8 mm or more, in the <Ui k="binDesigner.group.shape" /> group. While the wall is thinner, a warning shows above the slot controls.

The bin designer cuts slots only in walls of 0.8 mm or thicker.

### You can't select a compartment in Bento

Click the cell to draw a compartment there. You can select only the compartments that you drew. A plain cell of the grid does not count until you click it, and a bin with no dividers has nothing to select.

To select the whole floor of a bin with no dividers, pick a drawing grid, then drag from one corner of the canvas to the opposite corner. The bin still has one open space, and the panel now shows <Ui k="binDesigner.bento.floorRaise" /> and <Ui k="common.color" /> for it.

### The column or row count won't go higher

Make the bin wider or deeper, or make <Ui k="binDesigner.dividerThickness" /> thinner. Then add the column or row.

Each compartment must stay at least 5 mm wide. The bin designer ignores a grid change that makes a compartment smaller.

### Some compartment labels are gone after you change the grid

Press <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>Cmd</kbd>+<kbd>Z</kbd> on a Mac) to undo the change. The labels come back.

When you change the columns or rows, each label moves to the compartment at the same position. The bin designer clears a label with no compartment at its position, and a message tells you how many.

## Next steps

- [Scoops, fillets and pull tabs](./getting-things-out): make each compartment easy to empty.
- [Labels and text](./labels-and-text): put a label on each compartment.
- [Cutout basics](../cutouts/basics): cut the shapes of your tools into a bin.
- [Walls](./walls#choose-which-walls-get-the-pattern): put a pattern on the dividers.
